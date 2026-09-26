"use server";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminUser, type SessionUser } from "@/lib/session";
import { getClinicCurrentMonthBoundaries } from "@/lib/datetime";
import {
  getClinicMetrics as getClinicMetricsService,
  getAgentSpeedMetrics as getAgentSpeedMetricsService,
  type ClinicMetrics,
  type AgentSpeedMetricsRow,
} from "@/lib/services/reports";
import {
  getAttributionReport as getAttributionReportService,
  localDateKey,
  REPORTING_CURRENCY,
  type CampaignAttributionRow,
} from "@/lib/services/attribution";
import { getAgentXray as getAgentXrayService, type AgentXrayRow } from "@/lib/services/xray";
import type { Currency } from "@prisma/client";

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
 * Shared by every `/reports*` action below: resolves raw, possibly-empty
 * `dateFrom`/`dateTo` search params into a real `[from, to)` window,
 * defaulting to the current clinic-local calendar month when neither was
 * given. `to` (the service's own *exclusive* upper bound — see
 * `ReportDateRange`'s doc comment) is bumped forward one day from an
 * explicit `?dateTo=2026-03-31`, which means "through the end of March
 * 31st," rather than cutting the day off at its own midnight the way
 * `listLeads`'s pre-existing `dateTo` filter does (lib/services/leads.ts) —
 * a small, deliberate improvement scoped to this feature, not a fix
 * applied there. `dateFrom` needs no such adjustment: `gte` on a
 * calendar-date midnight already includes that whole day correctly.
 */
async function resolveReportDateRange(
  sessionUser: Pick<SessionUser, "clinicId">,
  rawSearchParams: Record<string, string | string[] | undefined>,
): Promise<{ from: Date; to: Date }> {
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

  return { from: from as Date, to: to as Date };
}

/** The *inclusive* last day to report back for display, not the exclusive
 * internal bound — subtracting 1ms turns "start of the day after" back
 * into "the very end of the last included day." */
function inclusiveDateTo(to: Date): string {
  return new Date(to.getTime() - 1).toISOString();
}

/**
 * The Sales Reporting dashboard's one read.
 */
export async function getClinicMetrics(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ClinicMetricsDto> {
  const sessionUser = await requireAdminUser();
  const { from, to } = await resolveReportDateRange(sessionUser, rawSearchParams);

  const metrics = await getClinicMetricsService(sessionUser.clinicId, { from, to });

  return {
    ...metrics,
    dateFrom: from.toISOString(),
    dateTo: inclusiveDateTo(to),
  };
}

export interface AgentSpeedMetricsDto {
  agents: AgentSpeedMetricsRow[];
  dateFrom: string;
  dateTo: string;
}

/**
 * Agent Speed & Performance Metrics — the leaderboard's one read.
 * Strictly ADMIN-only, same posture as `getClinicMetrics` above (a clinic
 * owner watching how fast each agent responds is exactly the kind of thing
 * an AGENT shouldn't see about their peers).
 */
export async function getAgentSpeedMetrics(rawSearchParams: Record<string, string | string[] | undefined>): Promise<AgentSpeedMetricsDto> {
  const sessionUser = await requireAdminUser();
  const { from, to } = await resolveReportDateRange(sessionUser, rawSearchParams);

  const agents = await getAgentSpeedMetricsService(sessionUser.clinicId, { from, to });

  return {
    agents,
    dateFrom: from.toISOString(),
    dateTo: inclusiveDateTo(to),
  };
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export interface AttributionReportDto {
  rows: CampaignAttributionRow[];
  reportingCurrency: Currency;
  /** Inclusive range, as ISO strings the date picker can read directly. */
  dateFrom: string;
  dateTo: string;
}

/**
 * Task 4.6 — the ROI dashboard's one read. ADMIN-only like every
 * `/reports*` action. `AttributionDaily` is keyed by clinic-local calendar
 * date, so an explicit `?dateFrom=`/`?dateTo=` is used as the literal
 * date it names (not converted to an instant first); the default is the
 * current clinic-local month, same as the other report tabs.
 */
export async function getAttributionReport(rawSearchParams: Record<string, string | string[] | undefined>): Promise<AttributionReportDto> {
  const sessionUser = await requireAdminUser();
  const flat = (key: string) => {
    const value = rawSearchParams[key];
    const single = Array.isArray(value) ? value[0] : value;
    return single && DATE_KEY.test(single) ? single : undefined;
  };

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: sessionUser.clinicId }, select: { timezone: true } });
  const month = getClinicCurrentMonthBoundaries(clinic.timezone);
  const fromDate = flat("dateFrom") ?? localDateKey(month.start, clinic.timezone);
  const toDate = flat("dateTo") ?? localDateKey(new Date(month.end.getTime() - 1), clinic.timezone);

  const rows = await getAttributionReportService(sessionUser.clinicId, { fromDate, toDate });

  return {
    rows,
    reportingCurrency: REPORTING_CURRENCY,
    dateFrom: `${fromDate}T00:00:00.000Z`,
    dateTo: `${toDate}T00:00:00.000Z`,
  };
}

export interface AgentXrayReportDto {
  agents: AgentXrayRow[];
  dateFrom: string;
  dateTo: string;
}

/**
 * Phase 5 — Manager's X-ray: speed to lead, touch cadence, SLA breaches
 * and calls per agent. ADMIN-only like every `/reports*` action; defaults
 * to the current clinic-local month. Metric definitions: lib/services/xray.ts.
 */
export async function getAgentXrayReport(rawSearchParams: Record<string, string | string[] | undefined>): Promise<AgentXrayReportDto> {
  const sessionUser = await requireAdminUser();
  const { from, to } = await resolveReportDateRange(sessionUser, rawSearchParams);

  const agents = await getAgentXrayService(sessionUser.clinicId, { from, to });

  return {
    agents,
    dateFrom: from.toISOString(),
    dateTo: inclusiveDateTo(to),
  };
}
