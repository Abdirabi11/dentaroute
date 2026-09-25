import type { Currency, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getClinicDayBoundaries } from "@/lib/datetime";

/* -------------------------------------------------------------------------
 * Task 4.6 — Revenue attribution (plan-phase4.md §4.6). Two halves:
 *
 * - `rollupClinicAttribution` — the nightly job's work. Joins spend
 *   (`AdSpendDaily`) with first-touch attribution (`LeadAttribution`) along
 *   Lead → Patient → TreatmentPlan → PlanDecision (ACCEPTED), converts every
 *   money figure into one reporting currency, and rewrites the clinic's
 *   `AttributionDaily` rows for the window.
 * - `getAttributionReport` — the dashboard's read. Only ever touches
 *   `AttributionDaily`, never the live tables.
 *
 * Attribution model: first touch. A patient's revenue is credited to the
 * `LeadAttribution` of their earliest attributed lead — nothing multi-touch.
 *
 * Event dating: each metric lands on the clinic-local day its event
 * happened — leads (and qualified leads) on the lead's creation day, offers
 * on `Lead.offerSentAt`, acceptances/revenue on the `PlanDecision` day. So a
 * lead from March accepted in June adds June revenue to its March campaign.
 * ---------------------------------------------------------------------- */

/** No per-clinic reporting-currency setting exists yet — every clinic
 * reports in GBP until one does. */
export const REPORTING_CURRENCY: Currency = "GBP";

/** MOCK FX — static rates, 1 unit of the key currency in GBP. Stands in for
 * the daily rates table (§4.6 "FxSnapshot pattern") until one is built;
 * every rollup row records exactly which rates it used (`fxRateUsed`), so
 * figures produced with these mocks stay identifiable after the switch. */
const MOCK_RATES_TO_GBP: Record<string, number> = {
  GBP: 1,
  EUR: 0.85,
  USD: 0.79,
  TRY: 0.02,
};

/** Rate to convert 1 unit of `from` into `to`, via GBP. Throws on an
 * unknown currency — a silently skipped currency would under-report spend
 * or revenue with no visible sign anything was wrong. */
function fxRate(from: string, to: string): number {
  const fromRate = MOCK_RATES_TO_GBP[from.toUpperCase()];
  const toRate = MOCK_RATES_TO_GBP[to.toUpperCase()];
  if (fromRate === undefined || toRate === undefined) {
    throw new Error(`No FX rate for ${from} → ${to}`);
  }
  return fromRate / toRate;
}

/** Sums per-currency minor amounts into the reporting currency. Converting
 * once per (row, currency) — not per source record — keeps rounding to a
 * single step. All currencies here use 2 minor digits, so minor → minor
 * conversion is a straight multiply. */
function convertToReporting(byCurrency: Map<string, number>, rates: Record<string, number>): number {
  let total = 0;
  for (const [currency, minor] of byCurrency) {
    const rate = fxRate(currency, REPORTING_CURRENCY);
    rates[currency] = rate;
    total += Math.round(minor * rate);
  }
  return total;
}

/* -------------------------------------------------------------------------
 * Taxonomy — the clinic's hand-maintained campaign naming convention, e.g.
 * "PM | AVRUPADIS | LF | EN-EUROPE | ABDI | ABO | V1". Parsed defensively
 * (§4.6): never throws, tolerates missing/extra segments.
 * ---------------------------------------------------------------------- */

export interface CampaignTaxonomy {
  market?: string;
  language?: string;
  angle?: string;
}

/** Matches the "LANG-MARKET" segment ("EN-EUROPE", "DE-DACH") wherever it
 * sits, rather than trusting a fixed position the convention doesn't
 * guarantee. */
const LANGUAGE_MARKET_SEGMENT = /^([A-Z]{2})-([A-Z][A-Z0-9_]*)$/;

/** Which segment carries the creative angle isn't defined anywhere in the
 * plan, so it isn't guessed: set this once the clinic confirms it. */
const ANGLE_SEGMENT_INDEX: number | null = null;

export function parseCampaignTaxonomy(campaignName: string | null | undefined): CampaignTaxonomy {
  if (!campaignName) return {};
  const segments = campaignName
    .split("|")
    .map((segment) => segment.trim().toUpperCase())
    .filter(Boolean);

  const taxonomy: CampaignTaxonomy = {};
  for (const segment of segments) {
    const match = LANGUAGE_MARKET_SEGMENT.exec(segment);
    if (match) {
      taxonomy.language = match[1];
      taxonomy.market = match[2];
      break;
    }
  }
  if (ANGLE_SEGMENT_INDEX !== null && segments[ANGLE_SEGMENT_INDEX]) {
    taxonomy.angle = segments[ANGLE_SEGMENT_INDEX];
  }
  return taxonomy;
}

/* -------------------------------------------------------------------------
 * Rollup
 * ---------------------------------------------------------------------- */

/** Clinic-local calendar date ("YYYY-MM-DD") of an instant. */
export function localDateKey(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** `@db.Date` columns read/write as UTC midnight. */
function dateKeyToDbDate(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00Z`);
}

interface AttributionRef {
  channel: string;
  campaignId: string | null;
  campaignName: string | null;
  adsetId: string | null;
  adId: string | null;
}

interface RollupGroup extends AttributionRef {
  dateKey: string;
  spendByCurrency: Map<string, number>;
  revenueByCurrency: Map<string, number>;
  leads: number;
  qualifiedLeads: number;
  offersSent: number;
  accepted: number;
}

const ATTRIBUTION_SELECT = {
  channel: true,
  campaignId: true,
  campaignName: true,
  adsetId: true,
  adId: true,
} satisfies Prisma.LeadAttributionSelect;

function addToCurrency(map: Map<string, number>, currency: string, minor: number): void {
  map.set(currency, (map.get(currency) ?? 0) + minor);
}

/** Revenue as the patient accepted it — the decision's frozen snapshot
 * (lib/services/portal.ts), falling back to the plan row only if the
 * snapshot is somehow missing its pricing. */
function acceptedRevenue(snapshot: Prisma.JsonValue, plan: { totalMinor: number; currency: string }): { minor: number; currency: string } {
  const snap = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : {};
  const minor = typeof snap.totalMinor === "number" ? snap.totalMinor : plan.totalMinor;
  const currency = typeof snap.currency === "string" ? snap.currency : plan.currency;
  return { minor, currency };
}

export interface RollupResult {
  clinicId: string;
  rows: number;
  fromDate: string;
  toDate: string;
}

/**
 * Recomputes the last `days` clinic-local days (today included) of
 * `AttributionDaily` for one clinic: delete the window, insert fresh rows,
 * in one transaction. The window must be wide enough to catch restated
 * spend (platforms revise ~7 days back) and leads that became qualified
 * after their creation day — the cron defaults to 90.
 */
export async function rollupClinicAttribution(clinicId: string, timeZone: string, days: number, now: Date = new Date()): Promise<RollupResult> {
  const toDate = localDateKey(now, timeZone);
  const fromDate = addDays(toDate, -(days - 1));
  const windowStart = getClinicDayBoundaries(timeZone, fromDate).start;
  const windowEnd = getClinicDayBoundaries(timeZone, toDate).end;
  const inWindow = { gte: windowStart, lt: windowEnd };

  const [spendRows, createdLeads, offeredLeads, acceptedDecisions] = await Promise.all([
    prisma.adSpendDaily.findMany({
      where: { clinicId, date: { gte: dateKeyToDbDate(fromDate), lte: dateKeyToDbDate(toDate) } },
    }),
    prisma.lead.findMany({
      where: { clinicId, createdAt: inWindow, attribution: { isNot: null } },
      select: { createdAt: true, firstContactAt: true, attribution: { select: ATTRIBUTION_SELECT } },
    }),
    prisma.lead.findMany({
      where: { clinicId, offerSentAt: inWindow, attribution: { isNot: null } },
      select: { offerSentAt: true, attribution: { select: ATTRIBUTION_SELECT } },
    }),
    // Lead → Patient → TreatmentPlan → PlanDecision, walked from the
    // decision end: each ACCEPTED decision's patient, and that patient's
    // earliest attributed lead (first touch).
    prisma.planDecision.findMany({
      where: { clinicId, decision: "ACCEPTED", createdAt: inWindow, plan: { deletedAt: null } },
      select: {
        createdAt: true,
        snapshot: true,
        plan: { select: { totalMinor: true, currency: true } },
        patient: {
          select: {
            leads: {
              where: { attribution: { isNot: null } },
              orderBy: { createdAt: "asc" },
              take: 1,
              select: { attribution: { select: ATTRIBUTION_SELECT } },
            },
          },
        },
      },
    }),
  ]);

  // Spend rows carry ids but no names; borrow the campaign name from any
  // lead attributed to the same campaign.
  const spendCampaignIds = [...new Set(spendRows.map((row) => row.campaignId))];
  const campaignNames = new Map(
    (
      await prisma.leadAttribution.findMany({
        where: { lead: { clinicId }, campaignId: { in: spendCampaignIds }, campaignName: { not: null } },
        distinct: ["campaignId"],
        select: { campaignId: true, campaignName: true },
      })
    ).map((row) => [row.campaignId, row.campaignName]),
  );

  const groups = new Map<string, RollupGroup>();
  // One row per (day, channel, ad) — or per (day, channel, campaign) when
  // there's no ad id — matching `@@unique([clinicId, date, channel, adId])`.
  const groupFor = (dateKey: string, ref: AttributionRef): RollupGroup => {
    const key = [dateKey, ref.channel, ref.adId ? `ad:${ref.adId}` : `campaign:${ref.campaignId ?? ""}`].join("|");
    let group = groups.get(key);
    if (!group) {
      group = {
        dateKey,
        ...ref,
        spendByCurrency: new Map(),
        revenueByCurrency: new Map(),
        leads: 0,
        qualifiedLeads: 0,
        offersSent: 0,
        accepted: 0,
      };
      groups.set(key, group);
    }
    group.campaignId ??= ref.campaignId;
    group.campaignName ??= ref.campaignName;
    group.adsetId ??= ref.adsetId;
    return group;
  };

  for (const row of spendRows) {
    const group = groupFor(row.date.toISOString().slice(0, 10), {
      channel: row.channel,
      campaignId: row.campaignId,
      campaignName: campaignNames.get(row.campaignId) ?? null,
      adsetId: row.adsetId,
      adId: row.adId,
    });
    addToCurrency(group.spendByCurrency, row.currency, row.spendMinor);
  }

  for (const lead of createdLeads) {
    if (!lead.attribution) continue;
    const group = groupFor(localDateKey(lead.createdAt, timeZone), lead.attribution);
    group.leads += 1;
    // "Reached a real conversation stage" — `firstContactAt` is stamped the
    // first time a lead leaves a NEW-kind stage (lib/services/leads.ts).
    if (lead.firstContactAt) group.qualifiedLeads += 1;
  }

  for (const lead of offeredLeads) {
    if (!lead.attribution || !lead.offerSentAt) continue;
    groupFor(localDateKey(lead.offerSentAt, timeZone), lead.attribution).offersSent += 1;
  }

  for (const decision of acceptedDecisions) {
    const firstTouch = decision.patient.leads[0]?.attribution;
    if (!firstTouch) continue; // not ad-attributed (referral, walk-in, …)
    const group = groupFor(localDateKey(decision.createdAt, timeZone), firstTouch);
    group.accepted += 1;
    const revenue = acceptedRevenue(decision.snapshot, decision.plan);
    addToCurrency(group.revenueByCurrency, revenue.currency, revenue.minor);
  }

  const rows: Prisma.AttributionDailyCreateManyInput[] = [...groups.values()].map((group) => {
    const rates: Record<string, number> = {};
    const spendMinor = convertToReporting(group.spendByCurrency, rates);
    const revenueMinor = convertToReporting(group.revenueByCurrency, rates);
    const taxonomy = parseCampaignTaxonomy(group.campaignName);
    return {
      clinicId,
      date: dateKeyToDbDate(group.dateKey),
      channel: group.channel,
      campaignId: group.campaignId,
      campaignName: group.campaignName,
      adsetId: group.adsetId,
      adId: group.adId,
      market: taxonomy.market ?? null,
      language: taxonomy.language ?? null,
      angle: taxonomy.angle ?? null,
      spendMinor,
      leads: group.leads,
      qualifiedLeads: group.qualifiedLeads,
      offersSent: group.offersSent,
      accepted: group.accepted,
      revenueMinor,
      reportingCurrency: REPORTING_CURRENCY,
      fxRateUsed: { source: "mock-static", reportingCurrency: REPORTING_CURRENCY, rates },
    };
  });

  await prisma.$transaction([
    prisma.attributionDaily.deleteMany({
      where: { clinicId, date: { gte: dateKeyToDbDate(fromDate), lte: dateKeyToDbDate(toDate) } },
    }),
    prisma.attributionDaily.createMany({ data: rows }),
  ]);

  return { clinicId, rows: rows.length, fromDate, toDate };
}

/* -------------------------------------------------------------------------
 * Report read
 * ---------------------------------------------------------------------- */

export interface CampaignAttributionRow {
  channel: string;
  campaignId: string | null;
  campaignName: string | null;
  market: string | null;
  language: string | null;
  spendMinor: number;
  leads: number;
  offersSent: number;
  accepted: number;
  revenueMinor: number;
}

/** Campaign-level totals over an inclusive `YYYY-MM-DD` range, read only
 * from `AttributionDaily`. Ratios (CPL, ROAS) are left to the caller: they
 * must be computed from these summed totals, never averaged per day. */
export async function getAttributionReport(clinicId: string, range: { fromDate: string; toDate: string }): Promise<CampaignAttributionRow[]> {
  const groups = await prisma.attributionDaily.groupBy({
    by: ["channel", "campaignId", "campaignName", "market", "language"],
    where: {
      clinicId,
      reportingCurrency: REPORTING_CURRENCY,
      date: { gte: dateKeyToDbDate(range.fromDate), lte: dateKeyToDbDate(range.toDate) },
    },
    _sum: { spendMinor: true, leads: true, offersSent: true, accepted: true, revenueMinor: true },
  });

  return groups
    .map((group) => ({
      channel: group.channel,
      campaignId: group.campaignId,
      campaignName: group.campaignName,
      market: group.market,
      language: group.language,
      spendMinor: group._sum.spendMinor ?? 0,
      leads: group._sum.leads ?? 0,
      offersSent: group._sum.offersSent ?? 0,
      accepted: group._sum.accepted ?? 0,
      revenueMinor: group._sum.revenueMinor ?? 0,
    }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.spendMinor - a.spendMinor);
}
