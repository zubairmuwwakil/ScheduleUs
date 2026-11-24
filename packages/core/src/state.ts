import type { AvailabilityMeta, BusyBlock, ManualRule, MemberState } from './types.ts';
import { STALE_AFTER_MS } from './constants.ts';

/**
 * Whether a member's availability can be trusted, and when it was last updated.
 *
 * | sync      | lastSyncAt          | hasManualData | state   | lastUpdatedAt |
 * |-----------|---------------------|---------------|---------|---------------|
 * | disabled  | (ignored)           | yes           | known   | lastEditedAt  |
 * | disabled  | (ignored)           | no            | unknown | null          |
 * | enabled   | null (never synced) | yes           | known   | lastEditedAt  |
 * | enabled   | null (never synced) | no            | unknown | null          |
 * | enabled   | fresh (<= 72 h)     | any           | known   | lastSyncAt    |
 * | enabled   | stale (> 72 h)      | yes           | known   | lastSyncAt    |
 * | enabled   | stale (> 72 h)      | no            | unknown | lastSyncAt    |
 *
 * Compute `hasManualData` with {@link hasManualData}.
 */
export function memberState(input: {
  meta: AvailabilityMeta;
  hasManualData: boolean;
  now: number;
}): { state: MemberState; lastUpdatedAt: number | null } {
  const { meta, hasManualData, now } = input;

  if (!meta.syncEnabled) {
    return hasManualData
      ? { state: 'known', lastUpdatedAt: meta.lastEditedAt }
      : { state: 'unknown', lastUpdatedAt: null };
  }

  if (meta.lastSyncAt === null) {
    return hasManualData
      ? { state: 'known', lastUpdatedAt: meta.lastEditedAt }
      : { state: 'unknown', lastUpdatedAt: null };
  }

  const fresh = now - meta.lastSyncAt <= STALE_AFTER_MS;
  return { state: fresh || hasManualData ? 'known' : 'unknown', lastUpdatedAt: meta.lastSyncAt };
}

/**
 * True when the user has entered anything by hand, independent of the caller's query window:
 * their own rules (userId match) exist in `rules`, their own manual busy blocks exist in
 * `blocks`, or `meta.lastEditedAt` is set (a finite number; anything else, e.g. `undefined` from a
 * loosely typed row, counts as not set). The database sets `profiles.last_edited_at` on every
 * manual block/rule edit, so a manual-only user stays `known` even when the caller fetched
 * blocks only for the viewed range and none fall in it. Callers must pass `lastEditedAt`
 * from the profile row, not derive it from the fetched rows.
 */
export function hasManualData(
  meta: Pick<AvailabilityMeta, 'userId' | 'lastEditedAt'>,
  rules: ManualRule[],
  blocks: BusyBlock[],
): boolean {
  const { userId } = meta;
  return Number.isFinite(meta.lastEditedAt) ||
    rules.some((r) => r.userId === userId) ||
    blocks.some((b) => b.userId === userId && b.source === 'manual');
}
