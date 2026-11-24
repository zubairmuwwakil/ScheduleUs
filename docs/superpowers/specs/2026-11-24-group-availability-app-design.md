# Group Availability App — Design (v1)

*Working name only. "OurCal" is an existing, active app (App Store id6461773071), so the product must be renamed before launch. Code should use a neutral package name (e.g. `avail`) so the rename is cheap.*

Date: 2026-11-24

## 1. Intent and the why

The founder keeps getting asked "are you free?" by their partner and friends, because nothing shows when they're busy. Their partner never knows when they're free; friends propose times the founder is already busy, when seeing "busy" would let them pick another time without asking.

**Core job:** let the people I trust see when I'm free or busy, at the level of detail I choose for each group, without me having to tell them. Group planning (finding a time for everyone, posting optional events) follows from that.

This is meant to launch as a product, not a personal tool.

**Positioning against the closest competitor.** Howbout already offers calendar sync and free/busy sharing with friends. v1 must do at least one thing clearly better. The bets for that:
- **Effortless busy-marking for people who don't keep a calendar** (many users don't; Howbout leans on sync).
- **Clear per-group privacy**: one simple rule per group about what that group sees.
- **Zero-install viewing**: friends can check your availability from a link.

## 2. Users

- **Sharer**: anyone who wants others to stop asking when they're free. Some keep Apple/Google calendars, some keep nothing.
- **Circle member**: partner, family, friends — sees the sharer's availability inside the app.
- **Link viewer**: someone without the app who opens a share link in a browser.

Groups are called **circles** in this doc (UI name is open). One user belongs to many circles.

## 3. Goals, non-goals, anti-goals

**Goals (v1)**
1. A user's busy times appear automatically from their phone calendars, or can be marked by hand in a couple of taps.
2. A user can be in multiple circles (partner, family, friends, …) and choose, per circle, how much detail that circle sees.
3. A circle shows everyone's availability together and highlights times when everyone is free.
4. Anyone in a circle can post an event; members opt in ("I'm in") or not.
5. A personal combined calendar shows the user's own schedule plus all circle events.
6. A user can share a web link showing their free/busy, viewable without the app.
7. Works on iPhone and Android from day one.

**Non-goals (v1)**
- In-app chat (people already plan in iMessage/WhatsApp).
- Automatic plan suggestions ("you're both free Wednesday") — planned v2.
- Writing events back to the user's Apple/Google calendar.
- Server-side Google Calendar sync (v2, to keep Google-only users fresh without opening the app).
- Payments / subscriptions.
- Home-screen widgets (v2, requires native Swift/Kotlin targets).
- Web app for circle members (web is link-viewing only).

**Anti-goals (failure even if it "works")**
- **Leaking details across circles.** Friends must never see a title or detail the user only shared with their partner. A privacy leak is worse than a missing feature.
- **Stale availability.** If shown availability is routinely wrong, people go back to asking, and the app has failed.
- **Becoming a chore.** If keeping it accurate takes ongoing effort, it dies. Manual marking must be fast; synced users should do nothing.
- **Requiring everyone to install before anything is useful.** A single user must get value on day one.

## 4. Constraints

- **Apple Calendar can only be read on-device** (EventKit). A website cannot read it. Google accounts added to the phone's calendar appear through the same on-device APIs (EventKit on iOS, CalendarContract on Android), so on-device reading covers both Apple and Google in v1.
- **Sync freshness is bounded by mobile OS rules.** Busy times refresh when the app is opened and when the OS grants background time; not real-time.
- **Both platforms required.** One Android user in a circle must not break that circle.
- **Sign in with Apple is required** by App Store rules if other social sign-in (Google) is offered.
- **Name**: cannot ship as "OurCal".

## 5. Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. React Native (Expo) app + small Next.js site + Supabase, TypeScript throughout** | One codebase for iOS/Android; availability/privacy logic written once and shared by app, web and server. Widgets need native targets later. | **Chosen** |
| B. Native Swift + Kotlin apps + web site | Best polish and OS integration, but two apps to build and keep in sync, and privacy logic re-implemented in three languages that can drift. | Rejected: slower; privacy-drift risk |
| C. Web app only | Fastest to ship, but cannot read Apple Calendar (the founder's own setup) and has weak push notifications. | Rejected: undermines the core |

The founder has shipped with React Native, Swift and Kotlin and chose A after the comparison. Native only wins if launching iPhone-only with deep Apple integration as the edge, which isn't the current bet.

## 6. Product design (v1)

### 6.1 Availability sources

**Synced calendars (on-device)**
- On first run, ask for calendar permission and let the user pick which device calendars count toward "busy" (e.g. include Work and Personal, exclude Holidays and Birthdays).
- Read a rolling window of events and upload them as **busy blocks**.
- Ignore events the user declined, events marked "free"/transparent, and all-day events by default (an all-day event counts as busy only if its availability is "busy").
- Sync triggers: app foreground, pull-to-refresh, and background task (`expo-background-task`).
- The app shows "Last updated <time>" on the user's own availability, and circle members see it on that person's row, so staleness is visible.

**Manual busy-marking** (the differentiator — invest in its UX)
- Quick presets: "Busy tonight", "Busy this weekend", "Busy weekday evenings this week".
- Drag on a week grid to paint busy time.
- Repeating blocks (e.g. work shift Mon–Fri 9–5, "every Tuesday 6–8 gym").
- Optional short label on manual blocks.
- Manual and synced blocks coexist; both count as busy.

**Available hours**
- Each user sets the hours they're generally open to plans (default 8:00–23:00). Outside those hours they're shown as unavailable, not "free", so overlap finding doesn't suggest 3 a.m.

**Time zones and travel**
- Repeating manual blocks and available hours are **wall-clock rules that follow the user**: "Mon–Fri 9–5" means 9–5 in whatever time zone the user's profile currently has. The profile time zone updates automatically from the device.
- Synced calendar events are absolute times (UTC) and are unaffected.

**Known vs unknown availability**
Every member's time is in one of three states: **busy**, **free**, or **unknown**.
- A member is *unknown* if they have set up no availability source at all (no calendar synced, no manual blocks or rules).
- A synced member becomes *unknown* (shown faded, "Last updated 4 days ago") when their last successful sync is older than **72 hours**, unless they also have manual rules, which keep counting.
- A manual-only member counts as known; "Last updated" for them shows when they last edited their availability.
- The "everyone free" band only counts members whose time is *free*; unknown members are excluded from the band and shown as "N of M free, K unknown".
- Data model needs per user: last successful sync time, and whether any availability source is set up.

### 6.2 Circles

- A user creates a circle, names it, and invites people by link (share via any messaging app).
- No hard circle type; optional templates (Partner, Family, Friends) only set defaults.
- Any member can invite others. The creator can remove members and delete the circle. (Role model beyond creator/member is out of scope.)
- **Joining requires approval.** Opening an invite link creates a *join request*; the requester sees nothing of the circle (not even member availability) until **any existing member** approves it with one tap. Members get a push notification for each request. Requests can be declined; declined users can request again only with a new link.
- Invite links are reusable and expire after 7 days. Any member can revoke a link.
- A new member's own detail level in that circle starts at **Free/busy**, whatever the circle template, until they change it.
- Circle size limit: 50 members in v1.

### 6.3 Privacy: what each circle sees

Each user chooses, **per circle**, one of two detail levels for how *they* appear to that circle:

| Level | Members see |
|---|---|
| **Details** | Busy blocks with event titles (default for Partner template) |
| **Free/busy** | Busy blocks with no titles (default for everything else) |

Plus a per-event **"Always private"** toggle: that event shows as busy-only everywhere, regardless of circle level. Synced events can be marked private from within the app (stored as an override keyed by the event's external id).

Rules:
- Filtering happens **on the server**, so a client never receives data the viewer isn't allowed to see. The mobile client must not be trusted to hide titles.
- Titles are uploaded only for users who have at least one circle at "Details". Otherwise only start/end times leave the device.
- Event locations, attendees, notes and URLs are **never** uploaded.
- Share-link viewers always get free/busy only.

### 6.4 Circle view

- A week view with one row/column per member showing busy/free, plus a highlighted band where **all members are free** (within everyone's available hours).
- Also shows "N of M free" for partial overlaps (e.g. "4 of 5 free Sat 7–10pm").
- Tapping a free slot starts "Post an event" prefilled with that time.

### 6.5 Events

- Any member posts an event to a circle: title, start/end, optional location text and note.
- Members respond **I'm in** / **Can't make it**; no response means undecided.
- Posting and responding send push notifications.
- Once a member opts in, the event counts as busy for that member in their other circles, **always as busy-only (no title)** regardless of those circles' detail level. The title belongs to the circle it was posted in and was often written by someone else (e.g. "Surprise party for Sam" must never reach Sam via the poster's Partner circle). Inside its own circle the event shows in full.
- The creator can edit or cancel. Edits/cancellation notify opted-in members.
- No polls/multiple time options in v1.

### 6.6 Personal combined calendar

- The user's own synced + manual busy time and all circle events they've opted into or not yet answered, colored by circle.
- This is the home screen.

### 6.7 Share link (web)

- Each user can create a personal link showing their free/busy for the next 4 weeks.
- No sign-in required to view. Shows: name, free/busy week grid, "Last updated", and a "Get the app" prompt.
- Revocable and regenerable; link token is long and unguessable.
- Circle invite links also open a web page ("Join <circle> — get the app") that deep-links into the app or the store.

### 6.8 Notifications (Expo push)

- Someone asked to join a circle you're in / your request was approved.
- New event posted in a circle.
- Someone opted in to your event.
- Event edited or cancelled.
- Per-circle mute.

### 6.9 Accounts

- Sign in with Apple, Google, or email magic link (Supabase Auth).
- Profile: display name, photo, time zone (auto-detected), available hours.
- Account deletion removes all user data (App Store requirement).

## 7. Technical design

### 7.1 Stack
- **Mobile:** Expo (React Native), TypeScript, Expo Router, `expo-calendar`, `expo-background-task`, `expo-notifications`.
- **Web:** Next.js (share-link and invite pages only).
- **Backend:** Supabase — Postgres, Auth, Row Level Security, Edge Functions where needed.
- **Repo:** single monorepo:
  - `apps/mobile`
  - `apps/web`
  - `packages/core` — shared types, availability merging, overlap finding, privacy filtering, recurrence expansion. Pure TypeScript, heavily unit-tested.
  - `supabase/` — migrations, RLS policies, functions, seed data.

### 7.2 Data (sketch — builder finalizes)
- `profiles` (user id, name, photo, time zone, available hours)
- `circles` (id, name, created_by)
- `circle_members` (circle_id, user_id, detail_level, muted, joined_at)
- `busy_blocks` (user_id, start_utc, end_utc, title nullable, source = device|manual, external_id nullable, is_private)
- `manual_rules` (user_id, recurrence rule, start/end time of day, label) — expanded into busy time by `packages/core`
- `events` (circle_id, created_by, title, start_utc, end_utc, location_text, note, status)
- `event_responses` (event_id, user_id, response)
- `share_links` (user_id, token, created_at, revoked_at)
- `invites` (circle_id, token, created_by, expires_at, revoked_at)
- `join_requests` (circle_id, user_id, invite_id, status = pending|approved|declined, decided_by, decided_at)
- per-user availability metadata: last successful sync time, has any availability source

All times stored in UTC; displayed in the viewer's local time zone.

### 7.3 Sync model
- Device sync uploads the full set of busy blocks in the window for the selected calendars and replaces that user's previous `source=device` blocks for the window (idempotent replace, keyed by external id).
- Window: today − 1 day to today + 8 weeks.
- Removing a calendar from the selection or revoking calendar permission deletes that user's synced blocks from the server.

### 7.4 Privacy enforcement
- Members read other members' availability only through a server-side path (RLS-protected view or RPC) that applies the viewer's allowed detail level and the per-event private flag. Raw `busy_blocks` rows of other users are never directly selectable.
- Share-link reads go through a function that returns free/busy only.
- `packages/core` privacy filter has tests for every combination of detail level × private flag × viewer type, and the database policies have matching tests.

### 7.5 Testing priorities
1. Privacy filtering (unit + database policy tests) — highest priority.
2. Overlap finding across time zones, available hours and DST changes.
3. Recurrence expansion for manual rules.
4. Device sync replace logic.

## 8. Success for v1

- The founder and their partner use it for two weeks and stop texting "when are you free?"
- Friends open the founder's share link instead of asking.
- A user who never syncs a calendar keeps their availability current using manual marking with under a minute of effort per week.

## 9. Decided by the founder

- Product is for launch, not personal use.
- Core problem: people can't see when you're free, so they keep asking.
- Multiple circles per user, each with its own calendar view; one combined personal calendar.
- Events can be posted to a circle and people opt in.
- No chat in v1.
- Must support both people who use Apple/Google calendars and people who don't.
- Stack: React Native with Expo.
- Joining a circle from an invite link requires one-tap approval by an existing member.

## 10. Calls made by Claude (founder to review)

- Two detail levels (Details, Free/busy) plus per-event "Always private", instead of more granular levels.
- Share links are free/busy only and cover 4 weeks.
- All-day events don't count as busy unless marked busy.
- Default available hours 8:00–23:00.
- Sync window 8 weeks; circle size limit 50.
- Any member can invite; only creator can remove members/delete circle.
- Supabase + Next.js + monorepo with shared `packages/core`.
- Sign-in: Apple, Google, email magic link.
- Events opted into show as busy-only (never titled) outside their own circle.
- Three availability states (busy / free / unknown); synced data goes stale after 72 hours.
- Repeating blocks and available hours follow the user's current time zone.
- Rollout: a private phase with just the founder and partner (the two-week success test) before inviting friends, then public launch. Plan should order privacy, sync and circle view first; share links and notifications after.

## 11. Left to the builder

UI component library, state management and data-fetching approach, exact schema and indexes, background-task scheduling details, visual design, analytics tooling, build/CI setup, app icon and naming placeholders.
