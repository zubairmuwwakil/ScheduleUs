import type {
  BusyBlock, CircleEvent, DetailLevel, EventResponse, Interval, ManualRule, VisibleBusy,
} from './types.ts';
import { expandRules } from './rules.ts';

/** Who is looking at the owner's calendar. */
export type Audience =
  | { kind: 'self' }
  | { kind: 'circle'; circleId: string; level: DetailLevel } // owner's level in that circle
  | { kind: 'share' };

/**
 * Title of an owner's busy block or rule occurrence as seen by `audience`.
 * Default-deny: only the self viewer, or a `details` circle for a non-private item, gets the title.
 */
function ownItemTitle(title: string | null, isPrivate: boolean, audience: Audience): string | null {
  if (audience.kind === 'self') return title;
  if (audience.kind === 'circle' && audience.level === 'details' && isPrivate === false) return title;
  return null;
}

/**
 * How a circle event the owner is in appears to `audience`: title and kind decided together.
 * Deny-by-default: only the self viewer and the event's own circle see it as a titled event.
 * Everywhere else (other circles, share viewers) it is plain untitled busy, so the slot cannot
 * even be recognised as a group event (spec 6.5; deliberately overrides the plan brief).
 * The own-circle match needs a non-empty string circleId on the audience that equals the
 * event's, so a loosely typed caller (e.g. raw `circle_id` rows) cannot match on
 * `undefined === undefined`.
 */
function eventView(event: CircleEvent, audience: Audience): { title: string | null; kind: 'busy' | 'event' } {
  if (audience.kind === 'self') return { title: event.title, kind: 'event' };
  if (
    audience.kind === 'circle' && typeof audience.circleId === 'string' && audience.circleId !== '' &&
    event.circleId === audience.circleId
  ) {
    return { title: event.title, kind: 'event' };
  }
  return { title: null, kind: 'busy' };
}

/**
 * The owner's busy time as `audience` may see it: blocks, rule occurrences and active events
 * the owner responded `in` to, each clipped to `range`, sorted by start then end, NOT merged.
 * Output objects carry only start/end/title/kind. Items not owned by `ownerId` are ignored.
 *
 * The audience is trusted as given; the server must decide it, never the client:
 * - `self` only when the viewer IS the owner (it reveals every title, private ones included);
 * - `circle` `circleId` and `level` must come from the server's membership lookup (the owner's
 *   level in a circle the viewer is actually in), not from request parameters.
 *
 * @throws InvalidTimeZoneError if `timeZone` cannot be resolved (for a non-empty `range`).
 */
export function visibleBusyFor(input: {
  ownerId: string;
  audience: Audience;
  blocks: BusyBlock[];
  rules: ManualRule[];
  timeZone: string; // owner's zone, for rule expansion
  events: CircleEvent[]; // events from ANY circle the owner belongs to
  responses: EventResponse[]; // owner's responses
  range: Interval;
}): VisibleBusy[] {
  const { ownerId, audience, range } = input;
  const out: VisibleBusy[] = [];
  if (!(range.end > range.start)) return out;

  const push = (start: number, end: number, title: string | null, kind: 'busy' | 'event') => {
    const s = Math.max(start, range.start);
    const e = Math.min(end, range.end);
    if (e > s) out.push({ start: s, end: e, title, kind });
  };

  for (const b of input.blocks) {
    if (b.userId !== ownerId) continue;
    push(b.start, b.end, ownItemTitle(b.title, b.isPrivate, audience), 'busy');
  }

  const ownRules = input.rules.filter((r) => r.userId === ownerId);
  for (const o of expandRules(ownRules, input.timeZone, range)) {
    push(o.start, o.end, ownItemTitle(o.label, o.isPrivate, audience), 'busy');
  }

  // Owner's latest response per event (last in array order wins).
  const response = new Map<string, 'in' | 'out'>();
  for (const r of input.responses) {
    if (r.userId === ownerId) response.set(r.eventId, r.response);
  }
  for (const ev of input.events) {
    if (ev.status !== 'active' || response.get(ev.id) !== 'in') continue;
    const view = eventView(ev, audience);
    push(ev.start, ev.end, view.title, view.kind);
  }

  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}
