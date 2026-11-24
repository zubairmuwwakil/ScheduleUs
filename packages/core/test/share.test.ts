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

test('index exports the full public API', () => {
  for (const name of [
    'mergeIntervals', 'subtractIntervals', 'clipIntervals', 'expandRules', 'availableWindows',
    'memberState', 'visibleBusyFor', 'buildCircleAvailability', 'buildShareAvailability',
  ] as const) {
    expect(typeof core[name]).toBe('function');
  }
  expect(core.STALE_AFTER_MS).toBe(259200000);
});
