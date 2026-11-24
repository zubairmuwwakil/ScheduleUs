import type {
  AvailabilityMeta, BusyBlock, CircleEvent, EventResponse, Interval, ManualRule, MemberState,
} from './types.ts';
import { SHARE_WINDOW_DAYS } from './constants.ts';
import { mergeIntervals } from './intervals.ts';
import { availableWindows, InvalidTimeZoneError } from './rules.ts';
import { hasManualData, memberState } from './state.ts';
import { visibleBusyFor } from './privacy.ts';

export type ShareAvailability = {
  state: MemberState; lastUpdatedAt: number | null; range: Interval; busy: Interval[];
  /** The owner's daily available hours in their zone over `range`; outside them they are unavailable, not free. */
  available: Interval[];
};

/**
 * What a share-link viewer sees over `range` = [now, now + 28 days):
 * - `busy`: the owner's busy time merged into plain `{start, end}` intervals: no titles, no
 *   kinds, so events and private items are indistinguishable.
 * - `available`: the owner's daily available hours in their zone over `range`, as
 *   `{start, end}`. Time outside `available` is unavailable, not free (spec 6.1).
 * - `state`/`lastUpdatedAt` per {@link memberState}. `busy` and `available` are returned even
 *   when `state` is `unknown` (e.g. stale sync); the caller decides how to present it.
 * - If the owner's time zone cannot be resolved (InvalidTimeZoneError), the result is
 *   `unknown` with `busy: []` and `available: []` (lastUpdatedAt as memberState gives).
 *   Any other error is rethrown.
 */
export function buildShareAvailability(input: {
  meta: AvailabilityMeta; blocks: BusyBlock[]; rules: ManualRule[];
  events: CircleEvent[]; responses: EventResponse[]; now: number;
}): ShareAvailability {
  const { meta, blocks, rules, events, responses, now } = input;
  const range: Interval = { start: now, end: now + SHARE_WINDOW_DAYS * 86_400_000 };
  const { state, lastUpdatedAt } = memberState({
    meta, hasManualData: hasManualData(meta, rules, blocks), now,
  });
  try {
    const visible = visibleBusyFor({
      ownerId: meta.userId, audience: { kind: 'share' }, blocks, rules, timeZone: meta.timeZone,
      events, responses, range,
    });
    const busy = mergeIntervals(visible).map((i) => ({ start: i.start, end: i.end }));
    const available = availableWindows(meta, range).map((i) => ({ start: i.start, end: i.end }));
    return { state, lastUpdatedAt, range, busy, available };
  } catch (e) {
    // Unresolvable zone: report unknown rather than a confidently empty (all-free) calendar.
    if (!(e instanceof InvalidTimeZoneError)) throw e;
    return { state: 'unknown', lastUpdatedAt, range, busy: [], available: [] };
  }
}
