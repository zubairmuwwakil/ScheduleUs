import type {
  AvailabilityMeta, BusyBlock, CircleEvent, DetailLevel, EventResponse, Interval, ManualRule,
  MemberState, VisibleBusy,
} from './types.ts';
import { subtractIntervals } from './intervals.ts';
import { availableWindows, InvalidTimeZoneError } from './rules.ts';
import { hasManualData, memberState } from './state.ts';
import { visibleBusyFor, type Audience } from './privacy.ts';

export type CircleMemberInput = {
  meta: AvailabilityMeta;
  level: DetailLevel; // this member's level in this circle
  blocks: BusyBlock[]; rules: ManualRule[];
  events: CircleEvent[]; responses: EventResponse[];
};
export type CircleSlot = { start: number; end: number; free: number; unknown: number; total: number; allFree: boolean };
export type CircleAvailability = {
  members: Array<{ userId: string; state: MemberState; lastUpdatedAt: number | null; busy: VisibleBusy[] }>;
  slots: CircleSlot[];
};

/**
 * What `viewerId` sees of a circle over `range`: each member's busy time filtered by their
 * level (the viewer sees their own in full), and slots partitioning `range` with how many
 * members are free / unknown. Unknown members are never free, so they block `allFree`.
 *
 * - `members` is in input order. Each member's `busy` items are clipped to `range` and sorted
 *   by start then end, but NOT merged (overlaps are kept so titles stay attached).
 * - A member's `events`/`responses` may span all of their circles: events of this circle show
 *   titled (`kind: 'event'`), events of other circles show as untitled plain busy.
 * - `level` on each member input is that member's own detail level in THIS circle.
 * - A member is `unknown` per {@link memberState}; unknown members still list their visible
 *   busy, contribute no free time, and count in every slot's `unknown`.
 * - A member whose time zone cannot be resolved (InvalidTimeZoneError) is reported as
 *   `unknown` with `busy: []` (lastUpdatedAt as memberState gives); other members are
 *   unaffected. Any other error is rethrown.
 * - Slots partition `range` exactly; adjacent slots with equal counts are merged.
 */
export function buildCircleAvailability(input: {
  viewerId: string; circleId: string; range: Interval; now: number; members: CircleMemberInput[];
}): CircleAvailability {
  const { viewerId, circleId, range, now } = input;
  const boundaries = new Set<number>([range.start, range.end]);

  const computed = input.members.map((m) => {
    const userId = m.meta.userId;
    const { state, lastUpdatedAt } = memberState({
      meta: m.meta, hasManualData: hasManualData(m.meta, m.rules, m.blocks), now,
    });
    const audience: Audience =
      userId === viewerId ? { kind: 'self' } : { kind: 'circle', circleId, level: m.level };
    let busy: VisibleBusy[];
    let windows: Interval[];
    try {
      busy = visibleBusyFor({
        ownerId: userId, audience, blocks: m.blocks, rules: m.rules, timeZone: m.meta.timeZone,
        events: m.events, responses: m.responses, range,
      });
      windows = availableWindows(m.meta, range);
    } catch (e) {
      // A member whose zone cannot be resolved has no trustworthy busy time or hours.
      if (!(e instanceof InvalidTimeZoneError)) throw e;
      return { userId, state: 'unknown' as const, lastUpdatedAt, busy: [], free: [] };
    }
    for (const x of [...busy, ...windows]) boundaries.add(x.start).add(x.end);
    const free = state === 'known' ? subtractIntervals(windows, busy) : [];
    return { userId, state, lastUpdatedAt, busy, free };
  });

  const members = computed.map(({ userId, state, lastUpdatedAt, busy }) => ({ userId, state, lastUpdatedAt, busy }));
  if (!(range.end > range.start)) return { members, slots: [] };

  const total = computed.length;
  const unknown = computed.filter((m) => m.state === 'unknown').length;
  const points = [...boundaries].filter((t) => t >= range.start && t <= range.end).sort((a, b) => a - b);
  // Per-member cursor into its sorted free intervals; every free edge is in `points`, so each
  // segment is either wholly inside one free interval or wholly outside all of them.
  const cursors = computed.map(() => 0);
  const slots: CircleSlot[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    let free = 0;
    computed.forEach((m, k) => {
      while (cursors[k]! < m.free.length && m.free[cursors[k]!]!.end <= start) cursors[k]!++;
      const f = m.free[cursors[k]!];
      if (f && f.start <= start) free++;
    });
    const last = slots[slots.length - 1];
    if (last && last.free === free && last.unknown === unknown) {
      last.end = end;
    } else {
      slots.push({ start, end, free, unknown, total, allFree: free === total });
    }
  }
  return { members, slots };
}
