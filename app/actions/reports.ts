"use server";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminUser } from "@/lib/session";
import { getClinicCurrentMonthBoundaries } from "@/lib/datetime";
import { getClinicMetrics as getClinicMetricsService, type ClinicMetrics } from "@/lib/services/reports";

/* -------------------------------------------------------------------------
 * Phase 2 Task 19 — Sales Reporting. *** CRITICAL: strictly ADMIN-only,
 * matching plan-phase2.md §6.5/§7 item 4's executive decision — no
 * `viewReports` flag, `requireAdminUser()` everywhere, same as `/admin`
 * and every ADMIN-only `/definitions/*` action. ***
 * ---------------------------------------------------------------------- */

// A URL search param that's present but empty should behave like the key
// being absent — same convention every other search-params schema in this
// app follows (lib/validation/crm.ts's own `emptyStringToUndefined`).
// Kept local rather than imported: this is the only Zod schema this
// feature needs, not enough surface area to earn a shared or dedicated
// validation file the way Operations' did (lib/validation/operations-schema.ts).
const emptyStringToUndefined = (value: unknown) => (value === "" ? undefined : value);
const reportsSearchParamsSchema = z.object({
  dateFrom: z.preprocess(emptyStringToUndefined, z.coerce.date().optional()),
  dateTo: z.preprocess(emptyStringToUndefined, z.coerce.date().optional()),
});

/** ISO-string DTO — this codebase never returns a raw `Date` from a
 * Server Action. Otherwise identical to `ClinicMetrics`; kept as its own
 * type (not a mapped `Omit`) since nothing here actually carries a `Date`
 * field to begin with — `getClinicMetrics` already returns plain numbers
 * and strings everywhere except the date-range boundaries this action
 * resolves before calling it. */
export interface ClinicMetricsDto extends ClinicMetrics {
  /** The actual [from, to) window the metrics below were computed over —
   * the picker's own default (current calendar month, clinic-local) when
   * neither `dateFrom`/`dateTo` was given, so the UI can show *which*
   * dates that default resolved to, not just silently use them. */
  dateFrom: string;
  dateTo: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The Sales Reporting dashboard's one read. `getClinicMetrics` (the
 * service) treats `to` as an *exclusive* upper bound (its own doc
 * comment explains why) — an explicit `?dateTo=2026-03-31` from the
 * picker means "through the end of March 31st," so it's bumped forward
 * by one day here to become that exclusive bound, rather than cutting the
 * day off at its own midnight the way `listLeads`'s pre-existing
 * `dateTo` filter does (lib/services/leads.ts) — a small, deliberate
 * improvement scoped to this new feature, not a fix applied there.
 * `dateFrom` needs no such adjustment: `gte` on a calendar-date midnight
 * already includes that whole day correctly.
 */
export async function getClinicMetrics(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ClinicMetricsDto> {
  const sessionUser = await requireAdminUser();

  const flatParams = Object.fromEntries(
    Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const parsed = reportsSearchParamsSchema.parse(flatParams);

  let from = parsed.dateFrom;
  let to = parsed.dateTo ? new Date(parsed.dateTo.getTime() + DAY_MS) : undefined;

  if (!from && !to) {
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: sessionUser.clinicId }, select: { timezone: true } });
    const boundaries = getClinicCurrentMonthBoundaries(clinic.timezone);
    from = boundaries.start;
    to = boundaries.end;
  }

  const metrics = await getClinicMetricsService(sessionUser.clinicId, { from, to });

  return {
    ...metrics,
    dateFrom: (from as Date).toISOString(),
    // Reported back as the *inclusive* last day shown, not the exclusive
    // internal bound — subtracting 1ms turns "start of the day after" back
    // into "the very end of the last included day" for display purposes.
    dateTo: new Date((to as Date).getTime() - 1).toISOString(),
  };
}
