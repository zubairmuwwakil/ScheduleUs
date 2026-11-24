import { test, expect } from 'vitest';
import * as core from '../src/index.ts';
import {
  buildShareAvailability,
  DEFAULT_AVAILABLE_END_MINUTE,
  DEFAULT_AVAILABLE_START_MINUTE,
  SHARE_WINDOW_DAYS,
  type AvailabilityMeta,
  type BusyBlock,
  type CircleEvent,
  type ManualRule,
} from '../src/index.ts';

const utc = (s: string) => Date.parse(s);
const NOW = utc('2026-11-24T12:00Z');
const DAY = 86_400_000;

const meta = (o: Partial<AvailabilityMeta> = {}): AvailabilityMeta => ({
  userId: 'a', timeZone: 'America/Toronto',
  availableStartMinute: DEFAULT_AVAILABLE_START_MINUTE,
  availableEndMinute: DEFAULT_AVAILABLE_END_MINUTE,
  syncEnabled: true, lastSyncAt: NOW, lastEditedAt: null, ...o,
});
const block = (start: string, end: string, o: Partial<BusyBlock> = {}): BusyBlock => ({
  id: `a-${start}`, userId: 'a', start: utc(start), end: utc(end),
  title: null, source: 'device', isPrivate: false, ...o,
});
const build = (o: Partial<Parameters<typeof buildShareAvailability>[0]> = {}) =>
  buildShareAvailability({ meta: meta(), blocks: [], rules: [], events: [], responses: [], now: NOW, ...o });

test('range is exactly 28 days from now', () => {
  expect(SHARE_WINDOW_DAYS).toBe(28);
  expect(build().range).toEqual({ start: NOW, end: NOW + 28 * DAY });
});

test('busy is merged intervals with no title field', () => {
  const r = build({
    blocks: [
      block('2026-11-25T14:00Z', '2026-11-25T16:00Z', { title: 'Standup' }),
      block('2026-11-25T15:00Z', '2026-11-25T17:00Z'),
      block('2026-11-26T14:00Z', '2026-11-26T15:00Z'),
    ],
  });
  expect(r.busy).toEqual([
    { start: utc('2026-11-25T14:00Z'), end: utc('2026-11-25T17:00Z') },
    { start: utc('2026-11-26T14:00Z'), end: utc('2026-11-26T15:00Z') },
  ]);
  for (const b of r.busy) expect(Object.keys(b).sort()).toEqual(['end', 'start']);
});

test('private and titled items all appear as plain busy', () => {
  // Wed Nov 25 2026 in Toronto (UTC-5); rule 09:00-10:00 local = 14:00-15:00Z.
  const rule: ManualRule = {
    id: 'r1', userId: 'a', weekdays: [3], startMinute: 540, endMinute: 600,
    label: 'Therapy', isPrivate: false, validFrom: '2026-11-25', validUntil: '2026-11-25',
  };
  const event: CircleEvent = {
    id: 'e1', circleId: 'c1', title: 'Game night',
    start: utc('2026-11-27T00:00Z'), end: utc('2026-11-27T02:00Z'), status: 'active',
  };
  const r = build({
    blocks: [
      block('2026-11-25T16:00Z', '2026-11-25T17:00Z', { title: 'Secret', isPrivate: true }),
      block('2026-11-25T18:00Z', '2026-11-25T19:00Z', { title: 'Dentist' }),
    ],
    rules: [rule],
    events: [event],
    responses: [{ eventId: 'e1', userId: 'a', response: 'in' }],
  });
  expect(r.busy).toEqual([
    { start: utc('2026-11-25T14:00Z'), end: utc('2026-11-25T15:00Z') },
    { start: utc('2026-11-25T16:00Z'), end: utc('2026-11-25T17:00Z') },
    { start: utc('2026-11-25T18:00Z'), end: utc('2026-11-25T19:00Z') },
    { start: utc('2026-11-27T00:00Z'), end: utc('2026-11-27T02:00Z') },
  ]);
  expect(JSON.stringify(r)).not.toMatch(/Secret|Dentist|Therapy|Game night/);
});

test('available is the owner\'s daily available hours over the window (Toronto, 8-23 EST)', () => {
  // Window Nov 24 12:00Z (07:00 EST) to Dec 22 12:00Z; EST (UTC-5) throughout. Expected
  // instants computed independently with Intl: 13:00Z to 04:00Z next day, Nov 24..Dec 21.
  const r = build({ blocks: [block('2026-11-25T14:00Z', '2026-11-25T16:00Z')] });
  expect(r.state).toBe('known');
  expect(r.available).toHaveLength(28);
  expect(r.available[0]).toEqual({ start: utc('2026-11-24T13:00Z'), end: utc('2026-11-25T04:00Z') });
  expect(r.available[27]).toEqual({ start: utc('2026-12-21T13:00Z'), end: utc('2026-12-22T04:00Z') });
  expect(r.available).toEqual(Array.from({ length: 28 }, (_, i) => ({
    start: utc('2026-11-24T13:00Z') + i * DAY, end: utc('2026-11-25T04:00Z') + i * DAY,
  })));
  for (const a of r.available) expect(Object.keys(a).sort()).toEqual(['end', 'start']);
  // busy is unchanged by the addition.
  expect(r.busy).toEqual([{ start: utc('2026-11-25T14:00Z'), end: utc('2026-11-25T16:00Z') }]);
});

test('stale synced user reports unknown', () => {
  const lastSyncAt = NOW - core.STALE_AFTER_MS - 1;
  const r = build({ meta: meta({ lastSyncAt }) });
  expect(r.state).toBe('unknown');
  expect(r.lastUpdatedAt).toBe(lastSyncAt);
});

test('manual-only user is known even with no rules or blocks in the window', () => {
  const edited = utc('2026-11-20T00:00Z');
  const offline = { syncEnabled: false, lastSyncAt: null };
  expect(build({ meta: meta({ ...offline, lastEditedAt: edited }) })).toMatchObject({
    state: 'known', lastUpdatedAt: edited, busy: [],
  });
  expect(build({ meta: meta({ ...offline, lastEditedAt: null }) })).toMatchObject({
    state: 'unknown', lastUpdatedAt: null, busy: [],
  });
});

test('invalid zone yields unknown with no busy and no available time', () => {
  const monFri: ManualRule = {
    id: 'r', userId: 'a', weekdays: [1, 2, 3, 4, 5], startMinute: 540, endMinute: 1020,
    label: 'Work', isPrivate: false, validFrom: null, validUntil: null,
  };
  const r = build({ meta: meta({ timeZone: 'Mars/Base' }), rules: [monFri] });
  expect(r).toEqual({
    state: 'unknown', lastUpdatedAt: NOW, range: { start: NOW, end: NOW + 28 * DAY }, busy: [], available: [],
  });
});

test('share builder does not swallow other errors', () => {
  expect(() => build({ events: null as any })).toThrow(TypeError);
});

test('stale synced user with an old manual edit is unknown unless they have own rules', () => {
  const stale = meta({ syncEnabled: true, lastSyncAt: NOW - 30 * DAY, lastEditedAt: NOW - 200 * DAY });
  const range = { start: NOW, end: NOW + 28 * DAY };
  const a = build({ meta: stale });
  expect({ ...a, available: a.available.length }).toEqual({
    state: 'unknown', lastUpdatedAt: NOW - 30 * DAY, range, busy: [], available: 28,
  });
  // Wed Nov 25 only, 09:00-10:00 Toronto = 14:00-15:00Z.
  const rule: ManualRule = {
    id: 'r', userId: 'a', weekdays: [3], startMinute: 540, endMinute: 600,
    label: null, isPrivate: false, validFrom: '2026-11-25', validUntil: '2026-11-25',
  };
  const b = build({ meta: stale, rules: [rule] });
  expect({ ...b, available: b.available.length }).toEqual({
    state: 'known', lastUpdatedAt: NOW - 30 * DAY, range,
    busy: [{ start: utc('2026-11-25T14:00Z'), end: utc('2026-11-25T15:00Z') }], available: 28,
  });
});

test('index exports the full public API', () => {
  for (const name of [
    'mergeIntervals', 'subtractIntervals', 'clipIntervals', 'expandRules', 'availableWindows',
    'memberState', 'visibleBusyFor', 'buildCircleAvailability', 'buildShareAvailability',
  ] as const) {
    expect(typeof core[name]).toBe('function');
  }
  expect(new core.InvalidTimeZoneError('X/Y')).toBeInstanceOf(RangeError);
  expect(core.STALE_AFTER_MS).toBe(259200000);
});
