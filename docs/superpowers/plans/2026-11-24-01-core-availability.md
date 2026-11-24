# Core Availability Logic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `packages/core`: the pure-TypeScript logic that turns users' busy blocks, repeating rules and events into what each viewer is allowed to see, plus where a circle is free.

**Architecture:** Pure functions, no I/O. All instants are epoch milliseconds (UTC), intervals half-open `[start, end)`. Wall-clock rules are expanded in the owner's IANA time zone. The same package is imported by the Supabase Edge Functions (Deno), the Expo app and the Next.js site, so privacy rules exist exactly once.

**Tech Stack:** TypeScript (strict), Vitest, `date-fns` v4 + `@date-fns/tz` for time-zone math.

**Spec:** `docs/superpowers/specs/2026-11-24-group-availability-app-design.md` (sections 6.1, 6.3, 6.4, 6.5, 6.7, 7.4, 7.5)

## Global Constraints

- All relative imports inside `packages/core/src` use explicit `.ts` extensions (`./types.ts`). Deno requires it; `tsconfig` already sets `allowImportingTsExtensions`.
- No Node-only APIs (`fs`, `Buffer`, `process`) in `src/`. Code must run in Deno, Hermes (React Native) and browsers.
- Only runtime dependencies allowed: `date-fns`, `@date-fns/tz`.
- Times: epoch ms numbers in all public types. Never `Date` objects in public signatures.
- Stale threshold: **72 hours** since last successful sync.
- Default available hours: **8:00–23:00** (minutes 480–1380).
- Share window: **28 days** from now. Device sync window: **now − 1 day to now + 56 days**.
- Circle size limit: **50** members.
- Event titles never leave their own circle; share-link viewers get free/busy only; event locations/notes are not part of any core output.
- Package name `@avail/core` (placeholder; product name is not final).

## Review Focus

1. **DST transition days.** A "Mon 9–17" rule in America/Toronto must be 13:00Z–21:00Z on Oct 26 2026 and 14:00Z–22:00Z on Nov 2 2026, and a rule whose local start falls in the spring-forward gap (Mar 8 2026, 02:30) must not throw or produce a negative interval. Test in Task 2.
2. **Overnight rules** (Fri 22:00–02:00) must end on Saturday, and a range starting at Saturday 00:00 must still include the 00:00–02:00 tail from Friday's occurrence. Test in Task 2.
3. **A viewer seeing themselves** must always see their own titles, even private ones, even in a free/busy circle. Test in Task 4.
4. **A member with zero data** must be `unknown`, never counted as free, and must block the "everyone free" band. Test in Task 5.
5. **Cancelled events and "out" responses** must never make anyone busy. Test in Task 5.

---

## File Structure

```
packages/core/
  src/
    index.ts          re-exports public API
    constants.ts      numeric constants from the spec
    types.ts          all shared types
    intervals.ts      merge/subtract/clip on Interval[]
    rules.ts          expand ManualRule[] and available hours in a time zone
    state.ts          known/unknown + lastUpdatedAt
    privacy.ts        filter busy items for a viewer
    circle.ts         buildCircleAvailability (members + overlap slots)
    share.ts          buildShareAvailability
  test/
    intervals.test.ts
    rules.test.ts
    state.test.ts
    privacy.test.ts
    circle.test.ts
    share.test.ts
```

---

### Task 1: Types, constants and interval math

**Files:**
- Create: `packages/core/src/types.ts`, `packages/core/src/constants.ts`, `packages/core/src/intervals.ts`
- Modify: `packages/core/src/index.ts`, `packages/core/package.json` (add `date-fns`, `@date-fns/tz` as dependencies)
- Test: `packages/core/test/intervals.test.ts`

**Interfaces:**
- Produces (`types.ts`), exactly:

```ts
export type Interval = { start: number; end: number }; // epoch ms, [start, end)
export type DetailLevel = 'details' | 'free_busy';
export type BusySource = 'device' | 'manual';
export type BusyBlock = {
  id: string; userId: string; start: number; end: number;
  title: string | null; source: BusySource; isPrivate: boolean;
};
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday
export type ManualRule = {
  id: string; userId: string; weekdays: Weekday[];
  startMinute: number; endMinute: number; // minutes after local midnight; end <= start means it ends next day
  label: string | null; isPrivate: boolean;
  validFrom: string | null; validUntil: string | null; // 'YYYY-MM-DD' local dates, inclusive
};
export type AvailabilityMeta = {
  userId: string; timeZone: string; // IANA
  availableStartMinute: number; availableEndMinute: number;
  syncEnabled: boolean; lastSyncAt: number | null; lastEditedAt: number | null;
};
export type CircleEvent = {
  id: string; circleId: string; title: string; start: number; end: number;
  status: 'active' | 'cancelled';
};
export type EventResponse = { eventId: string; userId: string; response: 'in' | 'out' };
export type VisibleBusy = { start: number; end: number; title: string | null; kind: 'busy' | 'event' };
export type MemberState = 'known' | 'unknown';
```

- Produces (`constants.ts`): `STALE_AFTER_MS = 72 * 3600_000`, `DEFAULT_AVAILABLE_START_MINUTE = 480`, `DEFAULT_AVAILABLE_END_MINUTE = 1380`, `SHARE_WINDOW_DAYS = 28`, `SYNC_WINDOW_PAST_DAYS = 1`, `SYNC_WINDOW_FUTURE_DAYS = 56`, `MAX_CIRCLE_MEMBERS = 50`, `INVITE_TTL_DAYS = 7`.
- Produces (`intervals.ts`):
  - `mergeIntervals(xs: Interval[]): Interval[]` — sorted, overlapping **and touching** intervals joined, empty/negative intervals dropped.
  - `subtractIntervals(from: Interval[], minus: Interval[]): Interval[]`
  - `clipIntervals(xs: Interval[], range: Interval): Interval[]`

- [ ] **Step 1: Add dependencies**

Run: `pnpm --dir packages/core add date-fns @date-fns/tz`
Expected: both listed under `dependencies` in `packages/core/package.json`.

- [ ] **Step 2: Write failing tests in `test/intervals.test.ts`**

```ts
test('merge joins overlapping and touching, drops empty', () => {
  expect(mergeIntervals([{start:5,end:7},{start:1,end:3},{start:3,end:4},{start:6,end:9},{start:10,end:10}]))
    .toEqual([{start:1,end:4},{start:5,end:9}]);
});
test('subtract splits intervals', () => {
  expect(subtractIntervals([{start:0,end:10}], [{start:2,end:3},{start:5,end:7}]))
    .toEqual([{start:0,end:2},{start:3,end:5},{start:7,end:10}]);
});
test('subtract with nothing to remove returns merged input', () => {
  expect(subtractIntervals([{start:0,end:2},{start:1,end:4}], [])).toEqual([{start:0,end:4}]);
});
test('clip trims to range and drops outside', () => {
  expect(clipIntervals([{start:-5,end:2},{start:8,end:20},{start:30,end:40}], {start:0,end:10}))
    .toEqual([{start:0,end:2},{start:8,end:10}]);
});
```

- [ ] **Step 3: Run to verify failure**

Run: `pnpm --dir packages/core test`
Expected: FAIL, functions not exported.

- [ ] **Step 4: Implement `types.ts`, `constants.ts`, `intervals.ts`; re-export all from `index.ts`**

- [ ] **Step 5: Run tests and typecheck**

Run: `pnpm --dir packages/core test && pnpm --dir packages/core typecheck`
Expected: all PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add packages/core pnpm-lock.yaml
git commit -m "feat(core): types, constants and interval math"
```

---

### Task 2: Rule and available-hours expansion in a time zone

**Files:**
- Create: `packages/core/src/rules.ts`
- Test: `packages/core/test/rules.test.ts`

**Interfaces:**
- Consumes: `Interval`, `ManualRule`, `AvailabilityMeta` from Task 1.
- Produces:
  - `expandRules(rules: ManualRule[], timeZone: string, range: Interval): Array<Interval & { ruleId: string; label: string | null; isPrivate: boolean }>` — every occurrence overlapping `range`, clipped to `range`, sorted by start.
  - `availableWindows(meta: Pick<AvailabilityMeta,'timeZone'|'availableStartMinute'|'availableEndMinute'>, range: Interval): Interval[]` — the daily available window in the user's zone, merged and clipped. If `availableEndMinute <= availableStartMinute` the window crosses midnight.

Approach: iterate local calendar days from (range.start − 1 day) to range.end in `timeZone` using `TZDate` from `@date-fns/tz`; for each day whose weekday is in `weekdays` and within `validFrom..validUntil`, build local start/end wall-clock times, convert to epoch ms. A local time inside a spring-forward gap resolves to the instant `TZDate` produces (shifted forward); if the resulting interval is empty or negative, skip it.

- [ ] **Step 1: Write failing tests**

```ts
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
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --dir packages/core test rules`
Expected: FAIL, not defined.

- [ ] **Step 3: Implement `expandRules` and `availableWindows` in `src/rules.ts`; export from `index.ts`**

- [ ] **Step 4: Run tests**

Run: `pnpm --dir packages/core test rules`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "feat(core): expand weekly rules and available hours across time zones"
```

---

### Task 3: Member state and last-updated

**Files:**
- Create: `packages/core/src/state.ts`
- Test: `packages/core/test/state.test.ts`

**Interfaces:**
- Consumes: `AvailabilityMeta`, `MemberState`, `STALE_AFTER_MS`.
- Produces: `memberState(input: { meta: AvailabilityMeta; hasManualData: boolean; now: number }): { state: MemberState; lastUpdatedAt: number | null }`

Rules (spec 6.1 "Known vs unknown"):
- no sync and no manual data → `unknown`, `lastUpdatedAt = null`
- manual data only → `known`, `lastUpdatedAt = lastEditedAt`
- sync enabled, `now − lastSyncAt <= 72h` → `known`, `lastUpdatedAt = lastSyncAt`
- sync enabled, stale or never synced, no manual data → `unknown`, `lastUpdatedAt = lastSyncAt`
- sync enabled, stale, has manual data → `known`, `lastUpdatedAt = lastSyncAt`

`hasManualData` = user has any manual busy block or any manual rule (the caller computes it).

- [ ] **Step 1: Write failing tests** — one `test` per rule above, named after the rule, plus the boundary: `now − lastSyncAt === STALE_AFTER_MS` is `known`, `+1` ms is `unknown`.
- [ ] **Step 2: Run to verify failure** — `pnpm --dir packages/core test state` → FAIL.
- [ ] **Step 3: Implement `memberState` in `src/state.ts`; export.**
- [ ] **Step 4: Run tests** — `pnpm --dir packages/core test state` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): member known/unknown state"`

---

### Task 4: Privacy filter

**Files:**
- Create: `packages/core/src/privacy.ts`
- Test: `packages/core/test/privacy.test.ts`

**Interfaces:**
- Consumes: `BusyBlock`, `CircleEvent`, `EventResponse`, `DetailLevel`, `VisibleBusy`, `expandRules`.
- Produces:

```ts
export type Audience =
  | { kind: 'self' }
  | { kind: 'circle'; circleId: string; level: DetailLevel } // owner's level in that circle
  | { kind: 'share' };

export function visibleBusyFor(input: {
  ownerId: string;
  audience: Audience;
  blocks: BusyBlock[];
  rules: ManualRule[];
  timeZone: string;                 // owner's zone, for rule expansion
  events: CircleEvent[];            // events from ANY circle the owner belongs to
  responses: EventResponse[];       // owner's responses
  range: Interval;
}): VisibleBusy[];                  // sorted by start, clipped to range, NOT merged (titles preserved)
```

Title rules (the heart of spec 6.3/6.5):

| Item | self | circle, level `details` | circle, level `free_busy` | share |
|---|---|---|---|---|
| busy block / rule occurrence, not private | title/label | title/label | null | null |
| busy block / rule occurrence, private | title/label | null | null | null |
| event in **this** circle, owner responded `in` | title | title | title | null |
| event in **another** circle, owner responded `in` | title | null | null | null |
| event with no response or `out`, or `cancelled` | omitted | omitted | omitted | omitted |

`kind` is `'event'` for events (even when title is null) and `'busy'` otherwise. Inside its own circle, an event's title is visible at both levels because the circle's members already see the event itself.

- [ ] **Step 1: Write failing tests** — one test per cell of the table above (named e.g. `'details circle hides private block title'`, `'event from another circle is untitled even at details'`, `'share audience never has titles'`, `'self sees private titles'`, `'cancelled event omitted'`, `'out response omitted'`), each asserting the exact `VisibleBusy[]`. Add `'never includes fields other than start,end,title,kind'` asserting `Object.keys(item).sort()` equals `['end','kind','start','title']` for every item across all audiences.
- [ ] **Step 2: Run to verify failure** — `pnpm --dir packages/core test privacy` → FAIL.
- [ ] **Step 3: Implement `visibleBusyFor` in `src/privacy.ts`; export `Audience` and the function.** Build output objects field-by-field (never spread source objects) so no extra fields leak.
- [ ] **Step 4: Run tests** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): per-audience privacy filter"`

---

### Task 5: Circle availability and overlap slots

**Files:**
- Create: `packages/core/src/circle.ts`
- Test: `packages/core/test/circle.test.ts`

**Interfaces:**
- Consumes: `visibleBusyFor`, `availableWindows`, `memberState`, `mergeIntervals`, `subtractIntervals`.
- Produces:

```ts
export type CircleMemberInput = {
  meta: AvailabilityMeta;
  level: DetailLevel;             // this member's level in this circle
  blocks: BusyBlock[]; rules: ManualRule[];
  events: CircleEvent[]; responses: EventResponse[];
};
export type CircleSlot = { start: number; end: number; free: number; unknown: number; total: number; allFree: boolean };
export type CircleAvailability = {
  members: Array<{ userId: string; state: MemberState; lastUpdatedAt: number | null; busy: VisibleBusy[] }>;
  slots: CircleSlot[];
};
export function buildCircleAvailability(input: {
  viewerId: string; circleId: string; range: Interval; now: number; members: CircleMemberInput[];
}): CircleAvailability;
```

Rules:
- Each member's `busy` uses audience `{kind:'self'}` when `userId === viewerId`, else `{kind:'circle', circleId, level}`.
- A member is **free** at an instant when: state is `known`, the instant is inside their `availableWindows`, and not inside any of their busy items. **Unknown** members count in `unknown`, never in `free`.
- `slots` partition `range` at every boundary of any member's busy items and available windows; adjacent slots with identical `(free, unknown)` are merged. `total = members.length`. `allFree = free === total` (one unknown member means no "everyone free" band — the conservative reading of spec 6.1, chosen so the app never suggests a time based on missing data).

- [ ] **Step 1: Write failing tests**
  - `'two known members free in the evening produce an allFree slot'` — range `2026-11-25T05:00Z`–`2026-11-26T05:00Z`; two Toronto members with default hours (window `13:00Z`–`2026-11-26T04:00Z`), both `syncEnabled:true, lastSyncAt: now`; A busy `13:00Z–23:00Z`, B busy `14:00Z–22:00Z` on Nov 25. Assert the slot `{ start: Date.parse('2026-11-25T23:00Z'), end: Date.parse('2026-11-26T04:00Z'), free: 2, unknown: 0, total: 2, allFree: true }` is present.
  - `'unknown member blocks allFree and is counted as unknown'` — add a third member with `syncEnabled:false`, no data; same window → `free: 2, unknown: 1, total: 3, allFree: false`.
  - `'outside available hours is not free'` — 07:00Z (02:00 Toronto) slot has `free: 0`.
  - `'cancelled event and out response do not make member busy'`.
  - `'viewer sees own titles, others filtered by their level'`.
  - `'adjacent identical slots are merged'` — assert no two consecutive slots share `(free, unknown)`.
- [ ] **Step 2: Run to verify failure** — FAIL.
- [ ] **Step 3: Implement `buildCircleAvailability` in `src/circle.ts`; export.**
- [ ] **Step 4: Run tests** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): circle availability and overlap slots"`

---

### Task 6: Share-link availability and public API check

**Files:**
- Create: `packages/core/src/share.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/share.test.ts`

**Interfaces:**
- Consumes: `visibleBusyFor`, `memberState`, `mergeIntervals`, `SHARE_WINDOW_DAYS`.
- Produces:

```ts
export type ShareAvailability = { state: MemberState; lastUpdatedAt: number | null; range: Interval; busy: Interval[] };
export function buildShareAvailability(input: {
  meta: AvailabilityMeta; blocks: BusyBlock[]; rules: ManualRule[];
  events: CircleEvent[]; responses: EventResponse[]; now: number;
}): ShareAvailability; // range = [now, now + 28 days); busy merged, no titles at all
```

- [ ] **Step 1: Write failing tests**
  - `'range is exactly 28 days from now'`.
  - `'busy is merged intervals with no title field'` — assert every item's keys are exactly `['end','start']`.
  - `'private and titled items all appear as plain busy'`.
  - `'stale synced user reports unknown'`.
  - `'index exports the full public API'` — import `* as core from '../src/index.ts'` and assert it has `mergeIntervals, subtractIntervals, clipIntervals, expandRules, availableWindows, memberState, visibleBusyFor, buildCircleAvailability, buildShareAvailability` as functions and `STALE_AFTER_MS === 259200000`.
- [ ] **Step 2: Run to verify failure** — FAIL.
- [ ] **Step 3: Implement `buildShareAvailability`; finalize `index.ts` exports.**
- [ ] **Step 4: Run full suite and typecheck**

Run: `pnpm --dir packages/core test && pnpm --dir packages/core typecheck`
Expected: all PASS, no type errors.

- [ ] **Step 5: Verify Deno can import the package** (the backend's Edge Functions depend on this)

Run: `npx -y deno@2 eval --config <(echo '{"imports":{"date-fns":"npm:date-fns@4","@date-fns/tz":"npm:@date-fns/tz@1"}}') "import * as c from './packages/core/src/index.ts'; console.log(typeof c.buildCircleAvailability)"`
Expected: prints `function`. If Deno is unavailable, note it in the commit message and skip; the backend plan re-checks this.

- [ ] **Step 6: Commit** — `git commit -m "feat(core): share-link availability; finalize public API"`
