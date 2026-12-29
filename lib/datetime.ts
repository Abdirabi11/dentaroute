/** The subset of `Clinic` this module needs — a structural type, not the
 * generated Prisma model, so callers can pass a partial/settings object
 * without importing `@prisma/client` here. */
export interface ClinicTimezone {
  timezone: string;
}

/**
 * The formatter every clinic-timestamp display should go through instead of
 * a bare `Date#toLocaleString` — that renders in whatever timezone the
 * *viewer's* browser happens to be in, which is wrong for clinic-facing
 * data (a lead's `lastActivityAt`, an activity's `createdAt`, …) that
 * should read the same regardless of which staff member, or which
 * timezone, is looking at it.
 */
export function clinicFormatter(clinic: ClinicTimezone, locale: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, {
    timeZone: clinic.timezone,
    dateStyle: "short",
    timeStyle: "short",
  });
}

/**
 * For `@db.Date` columns (e.g. `Lead.operationDate`) specifically — those
 * are calendar dates with no time-of-day, and Prisma reads them back as a
 * `Date` fixed at UTC midnight. Formatting that value in the clinic's own
 * timezone (as `clinicFormatter` does for real timestamps) would shift the
 * calendar date itself by a day for any clinic west of UTC — so this
 * formatter deliberately always uses `timeZone: "UTC"`, not the clinic's,
 * no matter which clinic/locale is asking. Takes only `locale`, not a
 * `clinic` param, so nothing can accidentally pass a real timezone in here.
 */
export function clinicDateFormatter(locale: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    dateStyle: "short",
  });
}

/**
 * [start, end) of "today" *in the clinic's own timezone*, as real UTC
 * instants — for `Task.dueAt` (a genuine `timestamptz`, unlike
 * `Lead.operationDate`'s `@db.Date`), a "due today" bucket must respect
 * the clinic's own calendar day, not the server's or a bare UTC midnight:
 * a clinic west of UTC would otherwise see "today" flip over hours before
 * its own midnight actually arrives.
 *
 * Computed via the standard offset round-trip (no date-math library
 * needed, matching this app's general restraint on new dependencies):
 * format `now` in the target zone to read off its current wall-clock date,
 * then derive the zone's *current* UTC offset by comparing that same
 * wall-clock reading (misread as UTC) against the real `now`. Applying
 * that offset to UTC midnight on the zone's calendar date gives the real
 * start-of-day instant.
 *
 * Known, accepted limitation: the offset used is the zone's offset *at
 * `now`*, not separately recomputed at the day boundary itself — on the
 * one or two days a year a DST transition actually happens, the boundary
 * can be off by the transition's delta (typically one hour). A dashboard
 * "due today" bucket misplacing a task by an hour on a DST-transition day
 * is an acceptable, documented tradeoff, not a correctness issue worth a
 * second `Intl.DateTimeFormat` pass and a two-step offset resolution for.
 */
export function getClinicTodayBoundaries(timezone: string, now: Date = new Date()): { start: Date; end: Date } {
  const DAY_MS = 24 * 60 * 60 * 1000;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;

  // `now`'s own wall-clock reading in the target zone, misread as if it
  // were already UTC — comparing this to the real `now` isolates exactly
  // the zone's current UTC offset (positive when the zone is ahead of UTC).
  const zonedNowAsUtc = new Date(`${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}Z`);
  // `parts` has no milliseconds, so drop `now`'s too: otherwise they leak into
  // the offset and `start` lands up to 999ms after midnight.
  const offsetMs = zonedNowAsUtc.getTime() - Math.floor(now.getTime() / 1000) * 1000;

  const midnightUtcOnZonedDate = new Date(`${get("year")}-${get("month")}-${get("day")}T00:00:00Z`);
  const start = new Date(midnightUtcOnZonedDate.getTime() - offsetMs);
  const end = new Date(start.getTime() + DAY_MS);
  return { start, end };
}

/**
 * Phase 2 Task 17 (Operations) — converts a plain wall-clock string with no
 * zone info ("YYYY-MM-DDTHH:mm", matching a native `<input
 * type="datetime-local">`'s own value format) into the real UTC instant it
 * represents *in `timeZone`*. This is the one place `OperationFlight.
 * scheduledAt`/`OperationTransfer.scheduledAt` actually get computed —
 * never the browser's own local zone (irrelevant to an airport's wall
 * clock) and never the clinic's zone either (plan-phase2.md §6.1's whole
 * point: a flight's time means something in the *airport's* zone).
 *
 * Same offset round-trip technique as `getClinicTodayBoundaries` above,
 * generalized from "midnight on a given date" to an arbitrary wall-clock
 * instant — kept as a separate, independent function rather than
 * refactoring that one to share this, so Task 16's already-verified
 * boundary math is never put at risk by a change made for Task 17's sake.
 */
export function zonedDateTimeToUtc(wallClockDateTime: string, timeZone: string): Date {
  // A deliberate misread: parse the wall-clock string as if it were
  // already UTC, purely to get a real `Date` instant to anchor the
  // `Intl.DateTimeFormat` round-trip below — its absolute value is
  // discarded once the real offset is known.
  const hasSeconds = /:\d{2}:\d{2}$/.test(wallClockDateTime);
  const guessUtc = new Date(`${wallClockDateTime}${hasSeconds ? "" : ":00"}Z`);
  if (Number.isNaN(guessUtc.getTime())) {
    throw new Error(`Invalid datetime: ${wallClockDateTime}`);
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(guessUtc);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;

  // How the guessed instant reads when displayed in `timeZone`, re-parsed
  // as if that reading were itself UTC — comparing this to the guess
  // isolates exactly `timeZone`'s UTC offset at this moment.
  const zonedReadingAsUtc = new Date(`${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}Z`);
  const offsetMs = zonedReadingAsUtc.getTime() - guessUtc.getTime();

  return new Date(guessUtc.getTime() - offsetMs);
}

/**
 * Task 4.3 (Appointment Scheduling) — [start, end) of an *arbitrary*
 * calendar date, in the clinic's own timezone, as real UTC instants.
 * `getClinicTodayBoundaries` above only ever answers "what day is it right
 * now" — the scheduling board needs the same boundary math for whichever
 * date a coordinator has navigated to (prev/next day), which may be years
 * away from `now`, so it's built directly on the already-verified
 * `zonedDateTimeToUtc` rather than that function's own "offset at now"
 * shortcut. `dateStr` is a plain `YYYY-MM-DD` calendar date — advancing to
 * the next day is pure calendar arithmetic (`Date.UTC`, no real timezone
 * involved), not a real-instant computation, so it can't itself drift
 * across a DST boundary the way an instant-based add could.
 */
export function getClinicDayBoundaries(timezone: string, dateStr: string): { start: Date; end: Date } {
  const start = zonedDateTimeToUtc(`${dateStr}T00:00`, timezone);

  const [year, month, day] = dateStr.split("-").map(Number);
  const nextDateStr = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  const end = zonedDateTimeToUtc(`${nextDateStr}T00:00`, timezone);

  return { start, end };
}

/**
 * The inverse of `zonedDateTimeToUtc` above — renders a real UTC instant
 * back into a "YYYY-MM-DDTHH:mm" wall-clock string *as it reads in
 * `timeZone`*, matching a native `<input type="datetime-local">`'s own
 * value format exactly. For pre-filling an edit form's flight/transfer
 * leg fields from an already-saved `scheduledAt`: it must show the time
 * the way it was originally entered (airport-local), not however the
 * editing agent's own browser timezone happens to be set. No offset
 * round-trip needed here — `Intl.DateTimeFormat`'s `timeZone` option
 * already does exactly this rendering natively.
 */
export function utcToZonedDateTimeInputValue(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/**
 * Phase 2 Task 19 (Sales Reporting) — [start, end) of the *current
 * calendar month, in the clinic's own timezone*, as real UTC instants.
 * "What month is it right now" is exactly as zone-sensitive as "what day
 * is it right now" (`getClinicTodayBoundaries`'s own reasoning) — a
 * clinic just west of UTC could otherwise see the month flip over hours
 * before its own local midnight on the 1st actually arrives. Built the
 * same way `getClinicTodayBoundaries` is (an offset round-trip), but via
 * the already-verified `zonedDateTimeToUtc` (Task 17) applied to the 1st
 * of this month and the 1st of next month, rather than re-deriving the
 * offset math a third time.
 *
 * Only the *default* date range for `/reports` uses this — an explicit
 * `?dateFrom=`/`?dateTo=` override from the picker is treated as a plain
 * calendar-date range instead (matching `listLeads`'s own existing
 * `dateFrom`/`dateTo` filter precedent, lib/services/leads.ts), not
 * reconverted through the clinic's zone: only "what is 'this month'
 * *right now*" is a real-time question sensitive enough to need it.
 */
export function getClinicCurrentMonthBoundaries(timezone: string, now: Date = new Date()): { start: Date; end: Date } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  const year = Number(get("year"));
  const month = Number(get("month")); // 1-12

  const start = zonedDateTimeToUtc(`${get("year")}-${get("month")}-01T00:00`, timezone);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthYear = month === 12 ? year + 1 : year;
  const end = zonedDateTimeToUtc(`${nextMonthYear}-${String(nextMonth).padStart(2, "0")}-01T00:00`, timezone);
  return { start, end };
}
