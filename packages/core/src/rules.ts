import { TZDate } from '@date-fns/tz';
import type { AvailabilityMeta, Interval, ManualRule } from './types.ts';
import { clipIntervals } from './intervals.ts';

const DAY_MINUTES = 1440;

/** A local calendar date. Calendar arithmetic is done in UTC, which has no DST. */
type LocalDay = { y: number; m: number; d: number; weekday: number; iso: string };

function localDay(y: number, m: number, d: number): LocalDay {
  const c = new Date(Date.UTC(y, m, d));
  const yy = c.getUTCFullYear();
  const mm = c.getUTCMonth();
  const dd = c.getUTCDate();
  const iso = `${String(yy).padStart(4, '0')}-${String(mm + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  return { y: yy, m: mm, d: dd, weekday: c.getUTCDay(), iso };
}

/** Epoch ms of `minute` minutes after local midnight of `day` in `timeZone` (minute may exceed 1440). */
function wallClock(day: LocalDay, minute: number, timeZone: string): number {
  const offsetDays = Math.floor(minute / DAY_MINUTES);
  const rest = minute - offsetDays * DAY_MINUTES;
  const target = offsetDays === 0 ? day : localDay(day.y, day.m, day.d + offsetDays);
  return new TZDate(target.y, target.m, target.d, Math.floor(rest / 60), rest % 60, timeZone).getTime();
}

/**
 * Daily wall-clock window [startMinute, endMinute) on each local day from the day before
 * `range.start` until `range.end`. `endMinute <= startMinute` means it ends the next day.
 * Raw (unclipped) intervals; empty/negative ones (e.g. DST gap) are skipped.
 */
function dailyOccurrences(
  timeZone: string,
  range: Interval,
  startMinute: number,
  endMinute: number,
  include: (day: LocalDay) => boolean,
): Interval[] {
  const out: Interval[] = [];
  const endMin = endMinute <= startMinute ? endMinute + DAY_MINUTES : endMinute;
  const first = new TZDate(range.start, timeZone);
  let day = localDay(first.getFullYear(), first.getMonth(), first.getDate() - 1);
  while (wallClock(day, 0, timeZone) < range.end) {
    if (include(day)) {
      const start = wallClock(day, startMinute, timeZone);
      const end = wallClock(day, endMin, timeZone);
      if (end > start) out.push({ start, end });
    }
    day = localDay(day.y, day.m, day.d + 1);
  }
  return out;
}

/** Every occurrence of `rules` overlapping `range`, clipped to `range`, sorted by start. */
export function expandRules(
  rules: ManualRule[],
  timeZone: string,
  range: Interval,
): Array<Interval & { ruleId: string; label: string | null; isPrivate: boolean }> {
  const out: Array<Interval & { ruleId: string; label: string | null; isPrivate: boolean }> = [];
  if (range.end <= range.start) return out;
  for (const rule of rules) {
    const weekdays = new Set<number>(rule.weekdays);
    const occurrences = dailyOccurrences(timeZone, range, rule.startMinute, rule.endMinute, (day) =>
      weekdays.has(day.weekday) &&
      (rule.validFrom === null || day.iso >= rule.validFrom) &&
      (rule.validUntil === null || day.iso <= rule.validUntil));
    for (const o of occurrences) {
      const start = Math.max(o.start, range.start);
      const end = Math.min(o.end, range.end);
      if (end > start) out.push({ start, end, ruleId: rule.id, label: rule.label, isPrivate: rule.isPrivate });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** The user's daily available window in their zone, merged and clipped to `range`. */
export function availableWindows(
  meta: Pick<AvailabilityMeta, 'timeZone' | 'availableStartMinute' | 'availableEndMinute'>,
  range: Interval,
): Interval[] {
  if (range.end <= range.start) return [];
  return clipIntervals(
    dailyOccurrences(meta.timeZone, range, meta.availableStartMinute, meta.availableEndMinute, () => true),
    range,
  );
}
