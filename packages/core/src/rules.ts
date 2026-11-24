import { tzOffset } from '@date-fns/tz';
import type { AvailabilityMeta, Interval, ManualRule } from './types.ts';
import { clipIntervals } from './intervals.ts';

const DAY_MINUTES = 1440;
const MINUTE_MS = 60_000;
const DAY_MS = DAY_MINUTES * MINUTE_MS;

/**
 * Thrown when a time zone cannot be resolved: not an IANA name or UTC offset the runtime knows,
 * missing/empty, or the runtime lacks the Intl support needed to read offsets (e.g. some
 * Hermes builds without `timeZoneName: 'longOffset'`). Expanding rules in such a zone would
 * silently produce nothing, which would read as "free all day".
 */
export class InvalidTimeZoneError extends RangeError {
  readonly timeZone: string;
  constructor(timeZone: string) {
    super(`Invalid or unsupported time zone: ${JSON.stringify(timeZone)}`);
    // Keep instanceof working when classes are down-levelled (e.g. Babel for Hermes).
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'InvalidTimeZoneError';
    this.timeZone = timeZone;
  }
}

/** Throws InvalidTimeZoneError unless `timeZone` yields a finite offset at `at` (or epoch 0 if `at` is not finite). */
function assertTimeZone(timeZone: string, at: number): void {
  const instant = Number.isFinite(at) ? at : 0;
  if (typeof timeZone !== 'string' || timeZone === '' || !Number.isFinite(tzOffset(timeZone, new Date(instant)))) {
    throw new InvalidTimeZoneError(timeZone);
  }
}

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

/** Offset of `timeZone` from UTC at `instant`, in ms (positive east). Host-zone independent. */
function offsetMs(timeZone: string, instant: number): number {
  return tzOffset(timeZone, new Date(instant)) * MINUTE_MS;
}

/** The local calendar date of `instant` in `timeZone`. */
function localDayOf(instant: number, timeZone: string): LocalDay {
  const c = new Date(instant + offsetMs(timeZone, instant));
  return localDay(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate());
}

/**
 * Epoch ms of `minute` minutes after local midnight of `day` in `timeZone` (minute may exceed 1440).
 * Resolved without the host zone: an ambiguous (fall-back) time maps to the EARLIER instant;
 * a time in a spring-forward gap shifts forward by the gap length (02:30 -> 03:30).
 */
function wallClock(day: LocalDay, minute: number, timeZone: string): number {
  // The wall-clock reading expressed as if it were UTC.
  const naive = Date.UTC(day.y, day.m, day.d) + minute * MINUTE_MS;
  // Offsets in force on either side of any transition near this time.
  const before = offsetMs(timeZone, naive - DAY_MS);
  const after = offsetMs(timeZone, naive + DAY_MS);
  let best: number | null = null;
  for (const o of [before, after]) {
    const instant = naive - o;
    if (offsetMs(timeZone, instant) === o && (best === null || instant < best)) best = instant;
  }
  // No valid candidate: the time is in a gap; read it with the pre-transition offset.
  return best ?? naive - before;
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
  const first = localDayOf(range.start, timeZone);
  let day = localDay(first.y, first.m, first.d - 1);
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

/**
 * Every occurrence of `rules` overlapping `range`, clipped to `range`, sorted by start.
 * @throws InvalidTimeZoneError if `timeZone` cannot be resolved (checked once, even with no rules).
 */
export function expandRules(
  rules: ManualRule[],
  timeZone: string,
  range: Interval,
): Array<Interval & { ruleId: string; label: string | null; isPrivate: boolean }> {
  assertTimeZone(timeZone, range.start);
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

/**
 * The user's daily available window in their zone, merged and clipped to `range`.
 * @throws InvalidTimeZoneError if `meta.timeZone` cannot be resolved.
 */
export function availableWindows(
  meta: Pick<AvailabilityMeta, 'timeZone' | 'availableStartMinute' | 'availableEndMinute'>,
  range: Interval,
): Interval[] {
  assertTimeZone(meta.timeZone, range.start);
  if (range.end <= range.start) return [];
  return clipIntervals(
    dailyOccurrences(meta.timeZone, range, meta.availableStartMinute, meta.availableEndMinute, () => true),
    range,
  );
}
