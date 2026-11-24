import { test, expect } from 'vitest';
import {
  buildCircleAvailability,
  DEFAULT_AVAILABLE_END_MINUTE,
  DEFAULT_AVAILABLE_START_MINUTE,
  type AvailabilityMeta,
  type BusyBlock,
  type CircleMemberInput,
  type CircleSlot,
  type ManualRule,
} from '../src/index.ts';

const utc = (s: string) => Date.parse(s);
const NOW = utc('2026-11-24T12:00Z');
const CIRCLE = 'c1';
// Wednesday Nov 25 2026, local midnight to midnight in Toronto (UTC-5).
const RANGE = { start: utc('2026-11-25T05:00Z'), end: utc('2026-11-26T05:00Z') };

const meta = (userId: string, o: Partial<AvailabilityMeta> = {}): AvailabilityMeta => ({
  userId, timeZone: 'America/Toronto',
  availableStartMinute: DEFAULT_AVAILABLE_START_MINUTE,
  availableEndMinute: DEFAULT_AVAILABLE_END_MINUTE,
  syncEnabled: true, lastSyncAt: NOW, lastEditedAt: null, ...o,
});
const block = (userId: string, start: string, end: string, o: Partial<BusyBlock> = {}): BusyBlock => ({
  id: `${userId}-${start}`, userId, start: utc(start), end: utc(end),
  title: null, source: 'device', isPrivate: false, ...o,
});
const member = (userId: string, o: Partial<CircleMemberInput> = {}): CircleMemberInput => ({
  meta: meta(userId), level: 'free_busy', blocks: [], rules: [], events: [], responses: [], ...o,
});
const build = (members: CircleMemberInput[], o: { viewerId?: string; range?: { start: number; end: number } } = {}) =>
  buildCircleAvailability({
    viewerId: o.viewerId ?? 'a', circleId: CIRCLE, range: o.range ?? RANGE, now: NOW, members,
  });
const slotAt = (slots: CircleSlot[], instant: number) =>
  slots.find((s) => s.start <= instant && instant < s.end);

const A_BUSY = block('a', '2026-11-25T13:00Z', '2026-11-25T23:00Z');
const B_BUSY = block('b', '2026-11-25T14:00Z', '2026-11-25T22:00Z');
const twoKnown = () => [member('a', { blocks: [A_BUSY] }), member('b', { blocks: [B_BUSY] })];

test('two known members free in the evening produce an allFree slot', () => {
  const { slots } = build(twoKnown());
  expect(slots).toContainEqual({
    start: utc('2026-11-25T23:00Z'), end: utc('2026-11-26T04:00Z'),
    free: 2, unknown: 0, total: 2, allFree: true,
  });
});

test('unknown member blocks allFree and is counted as unknown', () => {
  const unknown = member('c', { meta: meta('c', { syncEnabled: false, lastSyncAt: null }) });
  const result = build([...twoKnown(), unknown]);
  expect(result.slots).toContainEqual({
    start: utc('2026-11-25T23:00Z'), end: utc('2026-11-26T04:00Z'),
    free: 2, unknown: 1, total: 3, allFree: false,
  });
  expect(result.members[2]).toEqual({ userId: 'c', state: 'unknown', lastUpdatedAt: null, busy: [] });
  // Unknown at every instant of the range, never counted as free.
  expect(result.slots.every((s) => s.unknown === 1 && s.free <= 2 && !s.allFree)).toBe(true);
});

test('outside available hours is not free', () => {
  const { slots } = build(twoKnown());
  // 07:00Z is 02:00 in Toronto: nobody is busy, but it is outside both members' hours.
  expect(slotAt(slots, utc('2026-11-25T07:00Z'))).toEqual({
    start: RANGE.start, end: utc('2026-11-25T13:00Z'), free: 0, unknown: 0, total: 2, allFree: false,
  });
  // After 23:00 local (04:00Z) is also outside.
  expect(slotAt(slots, utc('2026-11-26T04:30Z'))).toMatchObject({ free: 0 });
});

test('cancelled event and out response do not make member busy', () => {
  const events = [
    { id: 'cancelled', circleId: CIRCLE, title: 'Dinner', status: 'cancelled' as const,
      start: utc('2026-11-26T00:00Z'), end: utc('2026-11-26T02:00Z') },
    { id: 'declined', circleId: CIRCLE, title: 'Drinks', status: 'active' as const,
      start: utc('2026-11-26T02:00Z'), end: utc('2026-11-26T03:00Z') },
  ];
  const a = member('a', {
    blocks: [A_BUSY], events,
    responses: [{ eventId: 'cancelled', userId: 'a', response: 'in' }, { eventId: 'declined', userId: 'a', response: 'out' }],
  });
  const result = build([a, member('b', { blocks: [B_BUSY] })], { viewerId: 'b' });
  expect(result.members[0]!.busy).toEqual([
    { start: A_BUSY.start, end: A_BUSY.end, title: null, kind: 'busy' },
  ]);
  expect(result.slots).toContainEqual({
    start: utc('2026-11-25T23:00Z'), end: utc('2026-11-26T04:00Z'),
    free: 2, unknown: 0, total: 2, allFree: true,
  });
});

test('an active event the member is in does make them busy', () => {
  const ev = { id: 'e', circleId: CIRCLE, title: 'Dinner', status: 'active' as const,
    start: utc('2026-11-26T00:00Z'), end: utc('2026-11-26T02:00Z') };
  const a = member('a', { blocks: [A_BUSY], events: [ev], responses: [{ eventId: 'e', userId: 'a', response: 'in' }] });
  const { slots } = build([a, member('b', { blocks: [B_BUSY] })]);
  expect(slotAt(slots, utc('2026-11-26T01:00Z'))).toMatchObject({ free: 1, allFree: false });
});

test('a member\'s event shows as titled only when it belongs to this circle', () => {
  // A is `in` on an active event in this circle and on one in another circle; B views.
  const here = { id: 'here', circleId: CIRCLE, title: 'Dinner', status: 'active' as const,
    start: utc('2026-11-26T00:00Z'), end: utc('2026-11-26T02:00Z') };
  const elsewhere = { id: 'elsewhere', circleId: 'c2', title: 'Book club', status: 'active' as const,
    start: utc('2026-11-26T03:00Z'), end: utc('2026-11-26T04:00Z') };
  const a = member('a', {
    level: 'details', events: [here, elsewhere],
    responses: [{ eventId: 'here', userId: 'a', response: 'in' }, { eventId: 'elsewhere', userId: 'a', response: 'in' }],
  });
  const result = build([a, member('b')], { viewerId: 'b' });
  expect(result.members[0]!.busy).toEqual([
    { start: utc('2026-11-26T00:00Z'), end: utc('2026-11-26T02:00Z'), title: 'Dinner', kind: 'event' },
    { start: utc('2026-11-26T03:00Z'), end: utc('2026-11-26T04:00Z'), title: null, kind: 'busy' },
  ]);
});

test('viewer sees own titles, others filtered by their level', () => {
  const a = member('a', { level: 'free_busy', blocks: [
    block('a', '2026-11-25T13:00Z', '2026-11-25T14:00Z', { title: 'Therapy', isPrivate: true }),
  ] });
  const b = member('b', { level: 'details', blocks: [
    block('b', '2026-11-25T15:00Z', '2026-11-25T16:00Z', { title: 'Lunch' }),
    block('b', '2026-11-25T17:00Z', '2026-11-25T18:00Z', { title: 'Doctor', isPrivate: true }),
  ] });
  const c = member('c', { level: 'free_busy', blocks: [
    block('c', '2026-11-25T19:00Z', '2026-11-25T20:00Z', { title: 'Gym' }),
  ] });
  const fromA = build([a, b, c], { viewerId: 'a' });
  expect(fromA.members).toEqual([
    { userId: 'a', state: 'known', lastUpdatedAt: NOW, busy: [
      { start: utc('2026-11-25T13:00Z'), end: utc('2026-11-25T14:00Z'), title: 'Therapy', kind: 'busy' },
    ] },
    { userId: 'b', state: 'known', lastUpdatedAt: NOW, busy: [
      { start: utc('2026-11-25T15:00Z'), end: utc('2026-11-25T16:00Z'), title: 'Lunch', kind: 'busy' },
      { start: utc('2026-11-25T17:00Z'), end: utc('2026-11-25T18:00Z'), title: null, kind: 'busy' },
    ] },
    { userId: 'c', state: 'known', lastUpdatedAt: NOW, busy: [
      { start: utc('2026-11-25T19:00Z'), end: utc('2026-11-25T20:00Z'), title: null, kind: 'busy' },
    ] },
  ]);
  // The other direction: B viewing sees own private title, but A's private item is untitled.
  const fromB = build([a, b, c], { viewerId: 'b' });
  expect(fromB.members.map((m) => m.busy)).toEqual([
    [{ start: utc('2026-11-25T13:00Z'), end: utc('2026-11-25T14:00Z'), title: null, kind: 'busy' }],
    [
      { start: utc('2026-11-25T15:00Z'), end: utc('2026-11-25T16:00Z'), title: 'Lunch', kind: 'busy' },
      { start: utc('2026-11-25T17:00Z'), end: utc('2026-11-25T18:00Z'), title: 'Doctor', kind: 'busy' },
    ],
    [{ start: utc('2026-11-25T19:00Z'), end: utc('2026-11-25T20:00Z'), title: null, kind: 'busy' }],
  ]);
});

test('adjacent identical slots are merged', () => {
  // A busy 13-18Z, B busy 18-23Z: one of the two is free from 13Z to 23Z, split at 18Z.
  const { slots } = build([
    member('a', { blocks: [block('a', '2026-11-25T13:00Z', '2026-11-25T18:00Z')] }),
    member('b', { blocks: [block('b', '2026-11-25T18:00Z', '2026-11-25T23:00Z')] }),
  ]);
  for (let i = 1; i < slots.length; i++) {
    const same = slots[i]!.free === slots[i - 1]!.free && slots[i]!.unknown === slots[i - 1]!.unknown;
    expect(same).toBe(false);
  }
  expect(slots).toContainEqual({
    start: utc('2026-11-25T13:00Z'), end: utc('2026-11-25T23:00Z'),
    free: 1, unknown: 0, total: 2, allFree: false,
  });
});

test('slots partition the range exactly', () => {
  const s = (start: string, end: string, free: number) =>
    ({ start: utc(start), end: utc(end), free, unknown: 0, total: 2, allFree: free === 2 });
  expect(build(twoKnown()).slots).toEqual([
    s('2026-11-25T05:00Z', '2026-11-25T13:00Z', 0),
    s('2026-11-25T13:00Z', '2026-11-25T14:00Z', 1),
    s('2026-11-25T14:00Z', '2026-11-25T22:00Z', 0),
    s('2026-11-25T22:00Z', '2026-11-25T23:00Z', 1),
    s('2026-11-25T23:00Z', '2026-11-26T04:00Z', 2),
    s('2026-11-26T04:00Z', '2026-11-26T05:00Z', 0),
  ]);
});

test('member with only manual data is known; another user\'s rows do not count', () => {
  const offline = { syncEnabled: false, lastSyncAt: null, lastEditedAt: utc('2026-11-20T00:00Z') };
  const rule: ManualRule = {
    id: 'r', userId: 'b', weekdays: [3], startMinute: 600, endMinute: 660,
    label: null, isPrivate: false, validFrom: null, validUntil: null,
  };
  const { members, slots } = build([
    // rule belongs to b, not a; a has never edited anything by hand
    member('a', { meta: meta('a', { ...offline, lastEditedAt: null }), rules: [rule] }),
    member('b', { meta: meta('b', offline), rules: [rule] }),
    member('c', { meta: meta('c', offline), blocks: [block('c', '2026-11-25T13:00Z', '2026-11-25T14:00Z', { source: 'manual' })] }),
  ]);
  expect(members.map((m) => [m.userId, m.state, m.lastUpdatedAt])).toEqual([
    ['a', 'unknown', null],
    ['b', 'known', utc('2026-11-20T00:00Z')],
    ['c', 'known', utc('2026-11-20T00:00Z')],
  ]);
  // b's rule: 10:00-11:00 Toronto = 15:00-16:00Z.
  expect(slotAt(slots, utc('2026-11-25T15:30Z'))).toMatchObject({ free: 1, unknown: 1, total: 3 });
  expect(slotAt(slots, utc('2026-11-25T16:30Z'))).toMatchObject({ free: 2, unknown: 1, total: 3, allFree: false });
});

test('manual-only member is known even with no rules or blocks in this range', () => {
  // The caller fetched only this week's rows; the member's manual edits lie elsewhere,
  // but lastEditedAt records that they have entered data by hand.
  const edited = utc('2026-11-20T00:00Z');
  const { members, slots } = build([
    member('a', { meta: meta('a', { syncEnabled: false, lastSyncAt: null, lastEditedAt: edited }) }),
    member('b', { meta: meta('b', { syncEnabled: false, lastSyncAt: null, lastEditedAt: null }) }),
  ]);
  expect(members.map((m) => [m.userId, m.state, m.lastUpdatedAt])).toEqual([
    ['a', 'known', edited],
    ['b', 'unknown', null],
  ]);
  // a is free over their available hours (13:00-04:00Z), b is unknown throughout.
  expect(slotAt(slots, utc('2026-11-25T18:00Z'))).toEqual({
    start: utc('2026-11-25T13:00Z'), end: utc('2026-11-26T04:00Z'), free: 1, unknown: 1, total: 2, allFree: false,
  });
});

test('member with an invalid zone is unknown; other members are unaffected', () => {
  const mars = member('c', {
    meta: meta('c', { timeZone: 'Mars/Base' }), // fresh sync: memberState alone would say known
    blocks: [block('c', '2026-11-25T15:00Z', '2026-11-25T16:00Z')],
  });
  const result = build([...twoKnown(), mars]);
  expect(result.members[2]).toEqual({ userId: 'c', state: 'unknown', lastUpdatedAt: NOW, busy: [] });
  expect(result.members.slice(0, 2).map((m) => [m.userId, m.state, m.busy.length])).toEqual([['a', 'known', 1], ['b', 'known', 1]]);
  // Same partition as two known members, with c counted unknown in every slot.
  const s = (start: string, end: string, free: number) =>
    ({ start: utc(start), end: utc(end), free, unknown: 1, total: 3, allFree: false });
  expect(result.slots).toEqual([
    s('2026-11-25T05:00Z', '2026-11-25T13:00Z', 0),
    s('2026-11-25T13:00Z', '2026-11-25T14:00Z', 1),
    s('2026-11-25T14:00Z', '2026-11-25T22:00Z', 0),
    s('2026-11-25T22:00Z', '2026-11-25T23:00Z', 1),
    s('2026-11-25T23:00Z', '2026-11-26T04:00Z', 2),
    s('2026-11-26T04:00Z', '2026-11-26T05:00Z', 0),
  ]);
  // A stale member with a bad zone keeps memberState's lastUpdatedAt too.
  const stale = NOW - 100 * 3600_000;
  const r2 = build([member('d', { meta: meta('d', { timeZone: 'Mars/Base', lastSyncAt: stale }) })]);
  expect(r2.members[0]).toEqual({ userId: 'd', state: 'unknown', lastUpdatedAt: stale, busy: [] });
});

test('errors other than InvalidTimeZoneError are not swallowed', () => {
  const broken = member('c', { events: null as any });
  expect(() => build([...twoKnown(), broken])).toThrow(TypeError);
});

test('cross-zone circle across a DST change: Toronto + London, London falls back Oct 25', () => {
  // Default 8-23 hours, fresh sync, no busy. Toronto stays EDT (UTC-4, falls back Nov 1);
  // London is BST (UTC+1) until Oct 25 01:00Z, then GMT. Expected instants computed
  // independently with Intl (minute walk, 08:00 <= local hour < 23:00 in both zones).
  const range = { start: utc('2026-10-24T00:00Z'), end: utc('2026-10-27T00:00Z') };
  const { slots } = build([
    member('a'),
    member('b', { meta: meta('b', { timeZone: 'Europe/London' }) }),
  ], { range });
  expect(slots.filter((s) => s.allFree)).toEqual([
    { start: utc('2026-10-24T12:00Z'), end: utc('2026-10-24T22:00Z'), free: 2, unknown: 0, total: 2, allFree: true },
    { start: utc('2026-10-25T12:00Z'), end: utc('2026-10-25T23:00Z'), free: 2, unknown: 0, total: 2, allFree: true },
    { start: utc('2026-10-26T12:00Z'), end: utc('2026-10-26T23:00Z'), free: 2, unknown: 0, total: 2, allFree: true },
  ]);
  expect(slots[0]!.start).toBe(range.start);
  expect(slots[slots.length - 1]!.end).toBe(range.end);
});

test('stale synced member stays unknown despite an old manual edit, unless they have own rules', () => {
  const DAY = 86_400_000;
  const stale = { syncEnabled: true, lastSyncAt: NOW - 30 * DAY, lastEditedAt: NOW - 200 * DAY };
  const rule: ManualRule = {
    id: 'r', userId: 'b', weekdays: [3], startMinute: 600, endMinute: 660,
    label: null, isPrivate: false, validFrom: null, validUntil: null,
  };
  const { members } = build([
    member('a', { meta: meta('a', stale) }),
    member('b', { meta: meta('b', stale), rules: [rule] }),
    member('c', { meta: meta('c', { syncEnabled: false, lastSyncAt: null, lastEditedAt: NOW - 200 * DAY }) }),
  ]);
  expect(members).toEqual([
    { userId: 'a', state: 'unknown', lastUpdatedAt: NOW - 30 * DAY, busy: [] },
    { userId: 'b', state: 'known', lastUpdatedAt: NOW - 30 * DAY, busy: [
      { start: utc('2026-11-25T15:00Z'), end: utc('2026-11-25T16:00Z'), title: null, kind: 'busy' },
    ] },
    { userId: 'c', state: 'known', lastUpdatedAt: NOW - 200 * DAY, busy: [] },
  ]);
});

test('empty or inverted range gives no slots but still lists members', () => {
  for (const range of [{ start: RANGE.start, end: RANGE.start }, { start: RANGE.end, end: RANGE.start }]) {
    const result = build(twoKnown(), { range });
    expect(result.slots).toEqual([]);
    expect(result.members.map((m) => [m.userId, m.state, m.busy])).toEqual([['a', 'known', []], ['b', 'known', []]]);
  }
});
