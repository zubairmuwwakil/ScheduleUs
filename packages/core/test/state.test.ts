import { test, expect } from 'vitest';
import {
  hasManualData, memberState, STALE_AFTER_MS, type AvailabilityMeta, type BusyBlock, type ManualRule,
} from '../src/index.ts';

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

test('hasManualData: own rules, own manual blocks, or lastEditedAt; independent of the query window', () => {
  const rule: ManualRule = {
    id: 'r', userId: 'u', weekdays: [1], startMinute: 540, endMinute: 600,
    label: null, isPrivate: false, validFrom: null, validUntil: null,
  };
  const block = (o: Partial<BusyBlock>): BusyBlock => ({
    id: 'b', userId: 'u', start: NOW, end: NOW + 1000, title: null, source: 'manual', isPrivate: false, ...o,
  });
  const m = meta();
  expect(hasManualData(m, [], [])).toBe(false);
  expect(hasManualData(meta({ lastEditedAt: NOW - 10 }), [], [])).toBe(true);
  // A loosely typed caller (e.g. snake_case `last_edited_at`) fails closed, not open.
  expect(hasManualData(meta({ lastEditedAt: undefined as any }), [], [])).toBe(false);
  expect(hasManualData(m, [rule], [])).toBe(true);
  expect(hasManualData(m, [{ ...rule, userId: 'x' }], [])).toBe(false);
  expect(hasManualData(m, [], [block({})])).toBe(true);
  expect(hasManualData(m, [], [block({ source: 'device' })])).toBe(false);
  expect(hasManualData(m, [], [block({ userId: 'x' })])).toBe(false);
});

test('hasManualData: lastEditedAt counts only when the user is not relying on a sync', () => {
  const edited = NOW - 200 * 86_400_000;
  const rule: ManualRule = {
    id: 'r', userId: 'u', weekdays: [1], startMinute: 540, endMinute: 600,
    label: null, isPrivate: false, validFrom: null, validUntil: null,
  };
  const staleSynced = meta({ syncEnabled: true, lastSyncAt: NOW - 30 * 86_400_000, lastEditedAt: edited });
  expect(hasManualData(staleSynced, [], [])).toBe(false);
  expect(hasManualData(staleSynced, [rule], [])).toBe(true);
  // Sync enabled but never synced: not relying on a sync yet, so lastEditedAt counts.
  expect(hasManualData(meta({ syncEnabled: true, lastSyncAt: null, lastEditedAt: edited }), [], [])).toBe(true);
  // Sync disabled: lastEditedAt counts even with a leftover lastSyncAt.
  expect(hasManualData(meta({ syncEnabled: false, lastSyncAt: NOW - 1000, lastEditedAt: edited }), [], [])).toBe(true);
});
