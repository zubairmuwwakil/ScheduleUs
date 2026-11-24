import { test, expect } from 'vitest';
import { memberState, STALE_AFTER_MS, type AvailabilityMeta } from '../src/index.ts';

const NOW = Date.parse('2026-11-24T12:00:00Z');
const meta = (o: Partial<AvailabilityMeta> = {}): AvailabilityMeta => ({
  userId: 'u', timeZone: 'America/Toronto', availableStartMinute: 480, availableEndMinute: 1380,
  syncEnabled: false, lastSyncAt: null, lastEditedAt: null, ...o,
});

test('no sync and no manual data is unknown with null lastUpdatedAt', () => {
  expect(memberState({ meta: meta(), hasManualData: false, now: NOW }))
    .toEqual({ state: 'unknown', lastUpdatedAt: null });
});

test('manual data only is known with lastEditedAt', () => {
  expect(memberState({ meta: meta({ lastEditedAt: NOW - 1000 }), hasManualData: true, now: NOW }))
    .toEqual({ state: 'known', lastUpdatedAt: NOW - 1000 });
});

test('sync enabled and fresh is known with lastSyncAt', () => {
  const m = meta({ syncEnabled: true, lastSyncAt: NOW - 1000, lastEditedAt: NOW - 5000 });
  expect(memberState({ meta: m, hasManualData: false, now: NOW })).toEqual({ state: 'known', lastUpdatedAt: NOW - 1000 });
  expect(memberState({ meta: m, hasManualData: true, now: NOW })).toEqual({ state: 'known', lastUpdatedAt: NOW - 1000 });
});

test('sync enabled, stale, no manual data is unknown with lastSyncAt', () => {
  const last = NOW - STALE_AFTER_MS - 1;
  expect(memberState({ meta: meta({ syncEnabled: true, lastSyncAt: last }), hasManualData: false, now: NOW }))
    .toEqual({ state: 'unknown', lastUpdatedAt: last });
});

test('sync enabled, never synced, no manual data is unknown with null', () => {
  expect(memberState({ meta: meta({ syncEnabled: true }), hasManualData: false, now: NOW }))
    .toEqual({ state: 'unknown', lastUpdatedAt: null });
});

test('sync enabled, stale, has manual data is known with lastSyncAt', () => {
  const last = NOW - STALE_AFTER_MS - 1;
  expect(memberState({ meta: meta({ syncEnabled: true, lastSyncAt: last, lastEditedAt: NOW - 10 }), hasManualData: true, now: NOW }))
    .toEqual({ state: 'known', lastUpdatedAt: last });
});

test('sync enabled, never synced, has manual data is known with lastEditedAt', () => {
  expect(memberState({ meta: meta({ syncEnabled: true, lastEditedAt: NOW - 10 }), hasManualData: true, now: NOW }))
    .toEqual({ state: 'known', lastUpdatedAt: NOW - 10 });
});

test('sync disabled ignores a leftover stale lastSyncAt', () => {
  const last = NOW - STALE_AFTER_MS * 2;
  expect(memberState({ meta: meta({ lastSyncAt: last }), hasManualData: false, now: NOW }))
    .toEqual({ state: 'unknown', lastUpdatedAt: null });
  expect(memberState({ meta: meta({ lastSyncAt: last, lastEditedAt: NOW - 10 }), hasManualData: true, now: NOW }))
    .toEqual({ state: 'known', lastUpdatedAt: NOW - 10 });
});

test('boundary: exactly STALE_AFTER_MS is known, +1 ms is unknown', () => {
  const at = (ms: number) => memberState({ meta: meta({ syncEnabled: true, lastSyncAt: NOW - ms }), hasManualData: false, now: NOW });
  expect(at(STALE_AFTER_MS).state).toBe('known');
  expect(at(STALE_AFTER_MS + 1).state).toBe('unknown');
});
