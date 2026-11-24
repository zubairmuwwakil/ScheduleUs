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
 * True when the user has manual data that should keep them `known` (see memberState).
 *
 * - Always: their own rules (userId match) in `rules`, or their own manual busy blocks
 *   (`source: 'manual'`) in `blocks`.
 * - `meta.lastEditedAt` (a finite number; anything else, e.g. `undefined` from a loosely typed
 *   row, counts as not set) counts ONLY when the user is not relying on a sync, i.e.
 *   `meta.syncEnabled` is false or `meta.lastSyncAt` is null. The database sets
 *   `profiles.last_edited_at` on every manual block/rule edit, so a manual-only user stays
 *   `known` even when the caller fetched rows only for the viewed range and none fall in it.
 * - For a sync-enabled user with a `lastSyncAt`, an old manual edit must not mask a stale
 *   sync: spec 6.1 makes a stale synced member unknown unless they have manual rules/blocks
 *   that keep counting, so only own rules/manual blocks in the input count there.
 *
 * Callers must pass `lastEditedAt`, `syncEnabled` and `lastSyncAt` from the profile row.
 */
export function hasManualData(
  meta: Pick<AvailabilityMeta, 'userId' | 'lastEditedAt' | 'syncEnabled' | 'lastSyncAt'>,
  rules: ManualRule[],
  blocks: BusyBlock[],
): boolean {
  const { userId } = meta;
  const notRelyingOnSync = !meta.syncEnabled || meta.lastSyncAt === null;
  return (notRelyingOnSync && Number.isFinite(meta.lastEditedAt)) ||
    rules.some((r) => r.userId === userId) ||
    blocks.some((b) => b.userId === userId && b.source === 'manual');
}
