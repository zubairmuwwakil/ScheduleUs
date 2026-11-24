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
