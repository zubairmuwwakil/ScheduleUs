import { test, expect } from 'vitest';
import { expandRules, availableWindows, type ManualRule } from '../src/index.ts';

const TOR = 'America/Toronto';
const MON_9_17: ManualRule = { id:'r1', userId:'u', weekdays:[1], startMinute:540, endMinute:1020,
  label:'Work', isPrivate:false, validFrom:null, validUntil:null };
const utc = (s: string) => Date.parse(s);

test('weekly rule respects DST: EDT before Nov 1 2026, EST after', () => {
  const out = expandRules([MON_9_17], TOR, { start: utc('2026-10-25T00:00Z'), end: utc('2026-11-08T00:00Z') });
  expect(out.map(o => [o.start, o.end])).toEqual([
    [utc('2026-10-26T13:00Z'), utc('2026-10-26T21:00Z')],
    [utc('2026-11-02T14:00Z'), utc('2026-11-02T22:00Z')],
  ]);
  expect(out[0]).toMatchObject({ ruleId:'r1', label:'Work', isPrivate:false });
});

test('overnight rule ends next day and its tail appears in a range starting at midnight', () => {
  const FRI_22_02: ManualRule = { ...MON_9_17, id:'r2', weekdays:[5], startMinute:1320, endMinute:120 };
  // Fri Nov 20 2026 22:00 EST = Nov 21 03:00Z; ends Sat 02:00 EST = 07:00Z
  const out = expandRules([FRI_22_02], TOR, { start: utc('2026-11-21T05:00Z'), end: utc('2026-11-22T05:00Z') });
  expect(out.map(o => [o.start, o.end])).toEqual([[utc('2026-11-21T05:00Z'), utc('2026-11-21T07:00Z')]]);
});

test('spring-forward gap does not throw or produce negative intervals', () => {
  const SUN_0230_0300: ManualRule = { ...MON_9_17, id:'r3', weekdays:[0], startMinute:150, endMinute:180 };
  const out = expandRules([SUN_0230_0300], TOR, { start: utc('2026-03-08T00:00Z'), end: utc('2026-03-09T00:00Z') });
  for (const o of out) expect(o.end).toBeGreaterThan(o.start);
});

test('validFrom/validUntil are inclusive local dates', () => {
  const r = { ...MON_9_17, validFrom:'2026-11-09', validUntil:'2026-11-16' };
  const out = expandRules([r], TOR, { start: utc('2026-11-01T00:00Z'), end: utc('2026-11-30T00:00Z') });
  expect(out.length).toBe(2); // Nov 9 and Nov 16
});

test('available windows default 8-23 in Toronto', () => {
  const w = availableWindows({ timeZone: TOR, availableStartMinute:480, availableEndMinute:1380 },
    { start: utc('2026-11-24T05:00Z'), end: utc('2026-11-25T05:00Z') });
  expect(w).toEqual([{ start: utc('2026-11-24T13:00Z'), end: utc('2026-11-25T04:00Z') }]);
});

test('fall-back day: Sun 0-6 rule spans 7 real hours on Nov 1 2026', () => {
  const SUN_0_6: ManualRule = { ...MON_9_17, id:'r4', weekdays:[0], startMinute:0, endMinute:360 };
  // 00:00 EDT = 04:00Z; 06:00 EST = 11:00Z
  const out = expandRules([SUN_0_6], TOR, { start: utc('2026-11-01T00:00Z'), end: utc('2026-11-02T00:00Z') });
  expect(out.map(o => [o.start, o.end])).toEqual([[utc('2026-11-01T04:00Z'), utc('2026-11-01T11:00Z')]]);
});

test('available window crossing midnight (18:00-02:00) is merged and clipped', () => {
  const w = availableWindows({ timeZone: TOR, availableStartMinute:1080, availableEndMinute:120 },
    { start: utc('2026-11-24T05:00Z'), end: utc('2026-11-25T05:00Z') });
  // Mon 18:00-Tue 02:00 tail clipped to Tue 00:00-02:00 (05:00Z-07:00Z); Tue 18:00 (23:00Z) to range end
  expect(w).toEqual([
    { start: utc('2026-11-24T05:00Z'), end: utc('2026-11-24T07:00Z') },
    { start: utc('2026-11-24T23:00Z'), end: utc('2026-11-25T05:00Z') },
  ]);
});
