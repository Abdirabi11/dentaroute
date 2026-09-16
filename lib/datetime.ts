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
