import type { AvailabilityMeta, BusyBlock, ManualRule, MemberState } from './types.ts';
import { STALE_AFTER_MS } from './constants.ts';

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

/** True when the user has entered anything by hand: a rule, or a manual busy block. */
export function hasManualData(userId: string, rules: ManualRule[], blocks: BusyBlock[]): boolean {
  return rules.some((r) => r.userId === userId) ||
    blocks.some((b) => b.userId === userId && b.source === 'manual');
}
