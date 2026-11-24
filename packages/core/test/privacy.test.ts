import { test, expect } from 'vitest';
import {
  InvalidTimeZoneError,
  visibleBusyFor,
  type Audience,
  type BusyBlock,
  type CircleEvent,
  type EventResponse,
  type ManualRule,
  type VisibleBusy,
} from '../src/index.ts';

const utc = (s: string) => Date.parse(s);
const OWNER = 'owner';
const OTHER = 'other';
// Monday Nov 23 2026, a whole UTC day.
const RANGE = { start: utc('2026-11-23T00:00Z'), end: utc('2026-11-24T00:00Z') };

const SELF: Audience = { kind: 'self' };
const DETAILS: Audience = { kind: 'circle', circleId: 'c1', level: 'details' };
const FREE_BUSY: Audience = { kind: 'circle', circleId: 'c1', level: 'free_busy' };
const SHARE: Audience = { kind: 'share' };
const ALL_AUDIENCES: Audience[] = [SELF, DETAILS, FREE_BUSY, SHARE];

const block = (o: Partial<BusyBlock> = {}): BusyBlock => ({
  id: 'b1', userId: OWNER, start: utc('2026-11-23T10:00Z'), end: utc('2026-11-23T11:00Z'),
  title: 'Dentist', source: 'device', isPrivate: false, ...o,
});
// Mondays 09:00-10:00 in the owner's zone (UTC here).
const rule = (o: Partial<ManualRule> = {}): ManualRule => ({
  id: 'r1', userId: OWNER, weekdays: [1], startMinute: 540, endMinute: 600,
  label: 'Gym', isPrivate: false, validFrom: null, validUntil: null, ...o,
});
const event = (o: Partial<CircleEvent> = {}): CircleEvent => ({
  id: 'e1', circleId: 'c1', title: 'Board games', start: utc('2026-11-23T14:00Z'),
  end: utc('2026-11-23T15:00Z'), status: 'active', ...o,
});
const resp = (eventId: string, response: 'in' | 'out', userId = OWNER): EventResponse =>
  ({ eventId, userId, response });

type Parts = {
  blocks?: BusyBlock[]; rules?: ManualRule[]; events?: CircleEvent[];
  responses?: EventResponse[]; range?: { start: number; end: number };
};
const vis = (audience: Audience, p: Parts = {}): VisibleBusy[] =>
  visibleBusyFor({
    ownerId: OWNER, audience, timeZone: 'UTC',
    blocks: p.blocks ?? [], rules: p.rules ?? [], events: p.events ?? [],
    responses: p.responses ?? [], range: p.range ?? RANGE,
  });

const B = { start: utc('2026-11-23T10:00Z'), end: utc('2026-11-23T11:00Z') };
const R = { start: utc('2026-11-23T09:00Z'), end: utc('2026-11-23T10:00Z') };
const E1 = { start: utc('2026-11-23T14:00Z'), end: utc('2026-11-23T15:00Z') };
const E2 = { start: utc('2026-11-23T16:00Z'), end: utc('2026-11-23T17:00Z') };

// ---------- busy blocks, not private ----------

test('self sees public block title', () => {
  expect(vis(SELF, { blocks: [block()] })).toEqual([{ ...B, title: 'Dentist', kind: 'busy' }]);
});
test('details circle sees public block title', () => {
  expect(vis(DETAILS, { blocks: [block()] })).toEqual([{ ...B, title: 'Dentist', kind: 'busy' }]);
});
test('free_busy circle hides public block title', () => {
  expect(vis(FREE_BUSY, { blocks: [block()] })).toEqual([{ ...B, title: null, kind: 'busy' }]);
});
test('share audience hides public block title', () => {
  expect(vis(SHARE, { blocks: [block()] })).toEqual([{ ...B, title: null, kind: 'busy' }]);
});

// ---------- busy blocks, private ----------

test('self sees private titles', () => {
  expect(vis(SELF, { blocks: [block({ isPrivate: true })], rules: [rule({ isPrivate: true })] })).toEqual([
    { ...R, title: 'Gym', kind: 'busy' },
    { ...B, title: 'Dentist', kind: 'busy' },
  ]);
});
test('details circle hides private block title', () => {
  expect(vis(DETAILS, { blocks: [block({ isPrivate: true })] })).toEqual([{ ...B, title: null, kind: 'busy' }]);
});
test('free_busy circle hides private block title', () => {
  expect(vis(FREE_BUSY, { blocks: [block({ isPrivate: true })] })).toEqual([{ ...B, title: null, kind: 'busy' }]);
});
test('share audience hides private block title', () => {
  expect(vis(SHARE, { blocks: [block({ isPrivate: true })] })).toEqual([{ ...B, title: null, kind: 'busy' }]);
});

// ---------- rule occurrences, not private ----------

test('self sees public rule label', () => {
  expect(vis(SELF, { rules: [rule()] })).toEqual([{ ...R, title: 'Gym', kind: 'busy' }]);
});
test('details circle sees public rule label', () => {
  expect(vis(DETAILS, { rules: [rule()] })).toEqual([{ ...R, title: 'Gym', kind: 'busy' }]);
});
test('free_busy circle hides public rule label', () => {
  expect(vis(FREE_BUSY, { rules: [rule()] })).toEqual([{ ...R, title: null, kind: 'busy' }]);
});
test('share audience hides public rule label', () => {
  expect(vis(SHARE, { rules: [rule()] })).toEqual([{ ...R, title: null, kind: 'busy' }]);
});

// ---------- rule occurrences, private ----------

test('self sees private rule label', () => {
  expect(vis(SELF, { rules: [rule({ isPrivate: true })] })).toEqual([{ ...R, title: 'Gym', kind: 'busy' }]);
});
test('details circle hides private rule label', () => {
  expect(vis(DETAILS, { rules: [rule({ isPrivate: true })] })).toEqual([{ ...R, title: null, kind: 'busy' }]);
});
test('free_busy circle hides private rule label', () => {
  expect(vis(FREE_BUSY, { rules: [rule({ isPrivate: true })] })).toEqual([{ ...R, title: null, kind: 'busy' }]);
});
test('share audience hides private rule label', () => {
  expect(vis(SHARE, { rules: [rule({ isPrivate: true })] })).toEqual([{ ...R, title: null, kind: 'busy' }]);
});

// ---------- events the owner is in ----------

const twoCircleEvents = {
  events: [event(), event({ id: 'e2', circleId: 'c2', title: 'Book club', start: E2.start, end: E2.end })],
  responses: [resp('e1', 'in'), resp('e2', 'in')],
};

test('self sees titles of events in every circle', () => {
  expect(vis(SELF, twoCircleEvents)).toEqual([
    { ...E1, title: 'Board games', kind: 'event' },
    { ...E2, title: 'Book club', kind: 'event' },
  ]);
});
test('details circle sees title of its own event', () => {
  expect(vis(DETAILS, { events: [event()], responses: [resp('e1', 'in')] }))
    .toEqual([{ ...E1, title: 'Board games', kind: 'event' }]);
});
test('free_busy circle still sees title of its own event', () => {
  expect(vis(FREE_BUSY, { events: [event()], responses: [resp('e1', 'in')] }))
    .toEqual([{ ...E1, title: 'Board games', kind: 'event' }]);
});
// Spec 6.5: outside its own circle an opted-in event is plain busy, so other circles
// cannot even tell the slot is a group event (deliberate deviation from the brief's kind rule).
test('event from another circle is untitled plain busy even at details', () => {
  expect(vis(DETAILS, twoCircleEvents)).toEqual([
    { ...E1, title: 'Board games', kind: 'event' },
    { ...E2, title: null, kind: 'busy' },
  ]);
});
test('event from another circle is untitled plain busy at free_busy', () => {
  expect(vis(FREE_BUSY, twoCircleEvents)).toEqual([
    { ...E1, title: 'Board games', kind: 'event' },
    { ...E2, title: null, kind: 'busy' },
  ]);
});
test('circle sharing no event with the owner sees every event as plain busy', () => {
  const other: Audience = { kind: 'circle', circleId: 'c3', level: 'details' };
  expect(vis(other, twoCircleEvents)).toEqual([
    { ...E1, title: null, kind: 'busy' },
    { ...E2, title: null, kind: 'busy' },
  ]);
});
test('share audience sees events as plain busy', () => {
  expect(vis(SHARE, twoCircleEvents)).toEqual([
    { ...E1, title: null, kind: 'busy' },
    { ...E2, title: null, kind: 'busy' },
  ]);
});
test('share audience never has titles', () => {
  // Every kind of titled item, including public ones and an event in "this" circle.
  const out = vis(SHARE, {
    blocks: [block()], rules: [rule()], ...twoCircleEvents,
  });
  expect(out).toEqual([
    { ...R, title: null, kind: 'busy' },
    { ...B, title: null, kind: 'busy' },
    { ...E1, title: null, kind: 'busy' },
    { ...E2, title: null, kind: 'busy' },
  ]);
});

// ---------- omitted events ----------

test('cancelled event omitted', () => {
  for (const a of ALL_AUDIENCES) {
    expect(vis(a, { events: [event({ status: 'cancelled' })], responses: [resp('e1', 'in')] })).toEqual([]);
  }
});
test('out response omitted', () => {
  for (const a of ALL_AUDIENCES) {
    expect(vis(a, { events: [event()], responses: [resp('e1', 'out')] })).toEqual([]);
  }
});
test('event with no response omitted', () => {
  for (const a of ALL_AUDIENCES) {
    expect(vis(a, { events: [event()], responses: [] })).toEqual([]);
  }
});

// ---------- controller rulings ----------

test('ignores blocks, rules and responses belonging to other users', () => {
  for (const a of ALL_AUDIENCES) {
    expect(vis(a, {
      blocks: [block({ userId: OTHER, title: 'Their secret' })],
      rules: [rule({ userId: OTHER, label: 'Their rule' })],
      events: [event()],
      responses: [resp('e1', 'in', OTHER)],
    })).toEqual([]);
  }
});
test('last response for an event wins', () => {
  expect(vis(SELF, { events: [event()], responses: [resp('e1', 'in'), resp('e1', 'out')] })).toEqual([]);
  expect(vis(SELF, { events: [event()], responses: [resp('e1', 'out'), resp('e1', 'in')] }))
    .toEqual([{ ...E1, title: 'Board games', kind: 'event' }]);
  // Another user's later response does not override the owner's.
  expect(vis(SELF, { events: [event()], responses: [resp('e1', 'in'), resp('e1', 'out', OTHER)] }))
    .toEqual([{ ...E1, title: 'Board games', kind: 'event' }]);
});
test('clips every item to range and drops non-overlapping or empty items', () => {
  const range = { start: utc('2026-11-23T09:30Z'), end: utc('2026-11-23T14:30Z') };
  const out = vis(SELF, {
    range,
    blocks: [
      block(), // fully inside
      block({ id: 'b2', start: utc('2026-11-23T05:00Z'), end: utc('2026-11-23T06:00Z') }), // before
      block({ id: 'b3', start: utc('2026-11-23T12:00Z'), end: utc('2026-11-23T12:00Z') }), // zero length
      block({ id: 'b4', start: utc('2026-11-23T14:30Z'), end: utc('2026-11-23T15:00Z') }), // touches end
    ],
    rules: [rule()], // 09:00-10:00 straddles range start
    events: [event(), event({ id: 'e3', start: utc('2026-11-23T20:00Z'), end: utc('2026-11-23T21:00Z') })],
    responses: [resp('e1', 'in'), resp('e3', 'in')],
  });
  expect(out).toEqual([
    { start: range.start, end: utc('2026-11-23T10:00Z'), title: 'Gym', kind: 'busy' },
    { ...B, title: 'Dentist', kind: 'busy' },
    { start: E1.start, end: range.end, title: 'Board games', kind: 'event' },
  ]);
});
test('sorted by start then end, overlapping items not merged', () => {
  const out = vis(SELF, {
    blocks: [
      block({ id: 'b2', start: utc('2026-11-23T14:00Z'), end: utc('2026-11-23T16:00Z'), title: 'Long' }),
      block({ id: 'b1', start: utc('2026-11-23T14:00Z'), end: utc('2026-11-23T14:30Z'), title: 'Short' }),
    ],
    events: [event()],
    responses: [resp('e1', 'in')],
  });
  expect(out).toEqual([
    { start: E1.start, end: utc('2026-11-23T14:30Z'), title: 'Short', kind: 'busy' },
    { ...E1, title: 'Board games', kind: 'event' },
    { start: E1.start, end: utc('2026-11-23T16:00Z'), title: 'Long', kind: 'busy' },
  ]);
});
test('self sees null title for an untitled block', () => {
  expect(vis(SELF, { blocks: [block({ title: null })] })).toEqual([{ ...B, title: null, kind: 'busy' }]);
});
test('never includes fields other than start,end,title,kind', () => {
  // Inputs carry extra fields (as a sloppy caller might pass DB rows) that must never leak.
  const extra = { location: '12 Secret St', notes: 'private notes', userId: OWNER };
  const blocks = [{ ...block(), ...extra } as BusyBlock, { ...block({ id: 'b2', isPrivate: true }), ...extra } as BusyBlock];
  const rules = [{ ...rule(), ...extra } as ManualRule];
  const events = [
    { ...event(), ...extra } as CircleEvent,
    { ...event({ id: 'e2', circleId: 'c2', start: E2.start, end: E2.end }), ...extra } as CircleEvent,
  ];
  const responses = [{ ...resp('e1', 'in'), ...extra }, { ...resp('e2', 'in'), ...extra }];
  for (const a of ALL_AUDIENCES) {
    const out = vis(a, { blocks, rules, events, responses });
    expect(out.length).toBe(5);
    for (const item of out) {
      expect(Object.keys(item).sort()).toEqual(['end', 'kind', 'start', 'title']);
    }
  }
});

// A loosely typed caller passing raw DB rows (snake_case `circle_id`) and an audience built
// without a circleId must not get the event title through `undefined === undefined`.
test('own-circle match requires a real circleId on both sides (sloppy rows default-deny)', () => {
  const { circleId: _drop, ...rest } = event({ title: 'Surprise party for Sam' });
  const sloppyEvent = { ...rest, circle_id: 'c1' } as any as CircleEvent;
  const sloppyAudiences = [
    { kind: 'circle', level: 'details' },
    { kind: 'circle', level: 'free_busy', circleId: undefined },
  ] as any as Audience[];
  for (const audience of sloppyAudiences) {
    expect(vis(audience, { events: [sloppyEvent], responses: [resp('e1', 'in')] }))
      .toEqual([{ ...E1, title: null, kind: 'busy' }]);
  }
  // Empty-string ids on both sides are not a match either.
  const blankEvent = event({ circleId: '', title: 'Surprise party for Sam' });
  const blankAudience: Audience = { kind: 'circle', circleId: '', level: 'details' };
  expect(vis(blankAudience, { events: [blankEvent], responses: [resp('e1', 'in')] }))
    .toEqual([{ ...E1, title: null, kind: 'busy' }]);
});

test('invalid owner zone propagates InvalidTimeZoneError (not swallowed)', () => {
  for (const a of ALL_AUDIENCES) {
    expect(() => visibleBusyFor({
      ownerId: OWNER, audience: a, timeZone: 'Mars/Base', blocks: [block()], rules: [rule()],
      events: [], responses: [], range: RANGE,
    })).toThrow(InvalidTimeZoneError);
  }
});
