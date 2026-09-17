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
  const offsetMs = zonedNowAsUtc.getTime() - now.getTime();

  const midnightUtcOnZonedDate = new Date(`${get("year")}-${get("month")}-${get("day")}T00:00:00Z`);
  const start = new Date(midnightUtcOnZonedDate.getTime() - offsetMs);
  const end = new Date(start.getTime() + DAY_MS);
  return { start, end };
}
