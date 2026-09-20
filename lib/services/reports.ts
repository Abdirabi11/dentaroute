import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Phase 2 Task 19 — Sales Reporting. Pure aggregation, no writes — every
 * query here is a `count`/`groupBy`/`aggregate`, never a mutation.
 * `requireAdminUser()`-gated one layer up (app/actions/reports.ts), not
 * here: this service takes `clinicId` on faith from its caller, the same
 * "auth is the action layer's job, ownership scoping is the service
 * layer's" split every other service in this app already follows.
 * ---------------------------------------------------------------------- */

export interface ReportDateRange {
  from?: Date;
  /** Exclusive upper bound — the instant *after* the range's last moment,
   * not the last moment itself. Callers who mean "through the end of
   * March 31st" pass the start of April 1st here, not March 31st's own
   * midnight — matches `getClinicTodayBoundaries`/`getClinicCurrentMonthBoundaries`'s
   * own [start, end) convention rather than an inclusive `lte` bound,
   * which is what let a whole day quietly get cut off at its own midnight
   * in `listLeads`'s pre-existing `dateTo` filter (lib/services/leads.ts)
   * — not fixed there since that's out of this task's scope, but not
   * repeated here either. */
  to?: Date;
}

export interface StageBreakdownRow {
  stageId: string;
  stageName: string;
  stageKind: string;
  count: number;
}

export interface SourceBreakdownRow {
  sourceId: string;
  sourceName: string;
  count: number;
}

export interface RevenueByCurrencyRow {
  currency: string;
  totalMinor: number;
  planCount: number;
}

export interface ClinicMetrics {
  totalLeads: number;
  convertedLeads: number;
  /** 0-1, not a percentage — the caller formats it (`toLocaleString`-free,
   * per this app's own no-bare-toLocaleString discipline, is the
   * component's job, not this service's). */
  conversionRate: number;
  stageBreakdown: StageBreakdownRow[];
  sourceBreakdown: SourceBreakdownRow[];
  revenueByCurrency: RevenueByCurrencyRow[];
}

/** Only `ACCEPTED` counts as realized revenue — `DRAFT` is explicitly
 * excluded per Task 19's own spec ("exclude drafts"), and the closest
 * faithful reading of its other half ("...discarded plans") given
 * `PlanStatus` (prisma/schema.prisma) has no literal `DISCARDED` value:
 * `SENT` is still open pipeline (nothing to count as revenue yet), and
 * `DECLINED`/`EXPIRED` are exactly what "discarded" describes — an offer
 * that went nowhere. Only `ACCEPTED` is money a patient actually
 * committed to. */
const REVENUE_STATUSES = ["ACCEPTED"] as const;

/**
 * Every clinic-wide sales metric for one date range, computed with
 * Prisma's own `count`/`groupBy`/`aggregate` (server-side, indexed) rather
 * than any in-memory pass over raw rows — this is the one place in this
 * app's Phase 2 work where that actually matters (`plan-phase2.md` §6.4's
 * own note on when to stop reaching for `filterGoingCold`-style in-memory
 * filtering).
 *
 * `dateRange` scopes every metric consistently: Lead-based ones by
 * `Lead.createdAt`, the revenue one by `TreatmentPlan.createdAt` — so the
 * whole report reads as one coherent "for this period" snapshot, not a
 * mix of different windows.
 */
export async function getClinicMetrics(clinicId: string, dateRange: ReportDateRange): Promise<ClinicMetrics> {
  const leadDateFilter: Prisma.DateTimeFilter | undefined =
    dateRange.from || dateRange.to
      ? { ...(dateRange.from ? { gte: dateRange.from } : {}), ...(dateRange.to ? { lt: dateRange.to } : {}) }
      : undefined;

  const leadWhere: Prisma.LeadWhereInput = {
    clinicId,
    ...(leadDateFilter ? { createdAt: leadDateFilter } : {}),
  };

  const [totalLeads, convertedLeads, stageCounts, sourceCounts, stages, sources, revenueGroups] = await Promise.all([
    prisma.lead.count({ where: leadWhere }),
    prisma.lead.count({ where: { ...leadWhere, patientId: { not: null } } }),
    prisma.lead.groupBy({ by: ["stageId"], where: leadWhere, _count: true }),
    prisma.lead.groupBy({ by: ["sourceId"], where: leadWhere, _count: true }),
    prisma.stage.findMany({ where: { clinicId }, select: { id: true, name: true, kind: true } }),
    prisma.source.findMany({ where: { clinicId }, select: { id: true, name: true } }),
    prisma.treatmentPlan.groupBy({
      by: ["currency"],
      where: {
        clinicId,
        deletedAt: null,
        status: { in: [...REVENUE_STATUSES] },
        ...(leadDateFilter ? { createdAt: leadDateFilter } : {}),
      },
      _sum: { totalMinor: true },
      _count: { _all: true },
    }),
  ]);

  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const sourceById = new Map(sources.map((source) => [source.id, source]));

  const stageBreakdown: StageBreakdownRow[] = stageCounts
    .map((row) => {
      const stage = stageById.get(row.stageId);
      return { stageId: row.stageId, stageName: stage?.name ?? "Unknown", stageKind: stage?.kind ?? "UNKNOWN", count: row._count };
    })
    .sort((a, b) => b.count - a.count);

  const sourceBreakdown: SourceBreakdownRow[] = sourceCounts
    .map((row) => {
      const source = sourceById.get(row.sourceId);
      return { sourceId: row.sourceId, sourceName: source?.name ?? "Unknown", count: row._count };
    })
    .sort((a, b) => b.count - a.count);

  const revenueByCurrency: RevenueByCurrencyRow[] = revenueGroups
    .map((row) => ({ currency: row.currency, totalMinor: row._sum.totalMinor ?? 0, planCount: row._count._all }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  return {
    totalLeads,
    convertedLeads,
    conversionRate: totalLeads > 0 ? convertedLeads / totalLeads : 0,
    stageBreakdown,
    sourceBreakdown,
    revenueByCurrency,
  };
}

/* -------------------------------------------------------------------------
 * Agent Speed & Performance Metrics — how fast each agent moves a lead
 * through first contact, plan assignment, and offer sent. Unlike
 * `getClinicMetrics` above, these are per-row computed diffs (a lead's own
 * `firstContactAt`/`planAssignedAt`/`offerSentAt` minus its `createdAt`),
 * not a plain count/sum `groupBy` can express — Postgres has no portable
 * "average of a computed column diff" via Prisma's aggregation API without
 * a raw query. Averaged in memory instead, over each clinic's own leads for
 * one report period (small, bounded), matching `getAgentMessageMetrics`'s
 * (lib/services/messages.ts) own median-over-raw-diffs convention for
 * exactly this class of duration metric.
 * ---------------------------------------------------------------------- */

export interface AgentSpeedMetricsRow {
  agentId: string;
  /** `User.name`, falling back to `.email`, then "Unknown" — same fallback
   * every other agent-display path in this app already uses. */
  agentName: string;
  totalLeads: number;
  /** `null` when none of this agent's leads in range have reached that
   * milestone yet — not `0`, which would misleadingly read as "instant." */
  avgTimeToFirstContactMs: number | null;
  avgTimeToPlanMs: number | null;
  avgTimeToOfferMs: number | null;
}

function averageMs(diffsMs: number[]): number | null {
  return diffsMs.length > 0 ? diffsMs.reduce((sum, diff) => sum + diff, 0) / diffsMs.length : null;
}

/**
 * One row per agent with at least one lead assigned in `dateRange`, scoped
 * by `Lead.createdAt` (the lead a stat is about, not whichever moment it
 * later moved) — sorted by `totalLeads` descending so the busiest agents
 * lead the table. Unassigned leads are excluded entirely: there's no agent
 * to average their speed into.
 */
export async function getAgentSpeedMetrics(clinicId: string, dateRange: ReportDateRange): Promise<AgentSpeedMetricsRow[]> {
  const dateFilter: Prisma.DateTimeFilter | undefined =
    dateRange.from || dateRange.to
      ? { ...(dateRange.from ? { gte: dateRange.from } : {}), ...(dateRange.to ? { lt: dateRange.to } : {}) }
      : undefined;

  const leads = await prisma.lead.findMany({
    where: {
      clinicId,
      assignedToId: { not: null },
      ...(dateFilter ? { createdAt: dateFilter } : {}),
    },
    select: {
      assignedToId: true,
      createdAt: true,
      firstContactAt: true,
      planAssignedAt: true,
      offerSentAt: true,
      assignedTo: { select: { name: true, email: true } },
    },
  });

  interface AgentBucket {
    agentName: string;
    totalLeads: number;
    firstContactDiffsMs: number[];
    planDiffsMs: number[];
    offerDiffsMs: number[];
  }

  const buckets = new Map<string, AgentBucket>();

  for (const lead of leads) {
    // Guaranteed non-null by the `assignedToId: { not: null }` filter above
    // — Prisma's generated type just can't express that from a `where`
    // clause alone.
    const agentId = lead.assignedToId as string;

    let bucket = buckets.get(agentId);
    if (!bucket) {
      bucket = {
        agentName: lead.assignedTo?.name || lead.assignedTo?.email || "Unknown",
        totalLeads: 0,
        firstContactDiffsMs: [],
        planDiffsMs: [],
        offerDiffsMs: [],
      };
      buckets.set(agentId, bucket);
    }

    bucket.totalLeads++;
    if (lead.firstContactAt) bucket.firstContactDiffsMs.push(lead.firstContactAt.getTime() - lead.createdAt.getTime());
    if (lead.planAssignedAt) bucket.planDiffsMs.push(lead.planAssignedAt.getTime() - lead.createdAt.getTime());
    if (lead.offerSentAt) bucket.offerDiffsMs.push(lead.offerSentAt.getTime() - lead.createdAt.getTime());
  }

  return Array.from(buckets.entries())
    .map(([agentId, bucket]) => ({
      agentId,
      agentName: bucket.agentName,
      totalLeads: bucket.totalLeads,
      avgTimeToFirstContactMs: averageMs(bucket.firstContactDiffsMs),
      avgTimeToPlanMs: averageMs(bucket.planDiffsMs),
      avgTimeToOfferMs: averageMs(bucket.offerDiffsMs),
    }))
    .sort((a, b) => b.totalLeads - a.totalLeads);
}
