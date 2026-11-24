import type { Interval } from './types.ts';

/** Sorted, overlapping and touching intervals joined, empty/negative dropped. */
export function mergeIntervals(xs: Interval[]): Interval[] {
  const sorted = xs
    .filter((x) => x.end > x.start)
    .map((x) => ({ start: x.start, end: x.end }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Interval[] = [];
  for (const x of sorted) {
    const last = out[out.length - 1];
    if (last && x.start <= last.end) {
      if (x.end > last.end) last.end = x.end;
    } else {
      out.push(x);
    }
  }
  return out;
}

/** Parts of `from` not covered by `minus`; merged and sorted. */
export function subtractIntervals(from: Interval[], minus: Interval[]): Interval[] {
  const cuts = mergeIntervals(minus);
  const out: Interval[] = [];
  for (const f of mergeIntervals(from)) {
    let cursor = f.start;
    for (const c of cuts) {
      if (c.end <= cursor) continue;
      if (c.start >= f.end) break;
      if (c.start > cursor) out.push({ start: cursor, end: c.start });
      cursor = Math.max(cursor, c.end);
      if (cursor >= f.end) break;
    }
    if (cursor < f.end) out.push({ start: cursor, end: f.end });
  }
  return out;
}

/** Intersect with `range`; merged and sorted. */
export function clipIntervals(xs: Interval[], range: Interval): Interval[] {
  return mergeIntervals(
    xs.map((x) => ({ start: Math.max(x.start, range.start), end: Math.min(x.end, range.end) })),
  );
}
