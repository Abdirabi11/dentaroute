"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PlanStatus, UserRole } from "@/app/generated/prisma/enums";

export interface StatusCount {
  status: PlanStatus;
  count: number;
}

export interface MonthlyPipelinePoint {
  /** `YYYY-MM`, sortable and locale-independent — the chart formats it for
   * display. */
  month: string;
  totalMinor: number;
}

export interface AgentPerformancePoint {
  userId: string;
  /** `user.name`, falling back to `user.email`, then a literal "Unknown" —
   * both `name` and `email` are nullable on `User` (prisma/schema.prisma). */
  name: string;
  totalPlans: number;
  totalRevenueMinor: number;
}

export interface ClinicAnalytics {
  clinicName: string | null;
  totalPlans: number;
  /** Sum of `totalMinor` across every plan, in the clinic's minor currency
   * unit. Note: `TreatmentPlan.currency` is per-plan (a clinic could in
   * theory mix GBP/USD/EUR), so summing raw minor units across different
   * currencies and formatting the result as one number is only exactly
   * correct for a single-currency clinic — the realistic case today, since
   * nothing in the product lets a user pick a currency per patient. */
  totalPipelineValueMinor: number;
  averageDealSizeMinor: number;
  acceptedCount: number;
  statusBreakdown: StatusCount[];
  /** Pipeline value grouped by the month each plan was created, oldest
   * first. Prisma's `groupBy` can only group by an exact column value, not
   * a derived expression like a month truncation, so this is aggregated in
   * JS from a lightweight `{ createdAt, totalMinor }` projection instead of
   * a raw SQL `date_trunc` query — plenty fast at a single clinic's scale,
   * and avoids hand-written SQL for a scaffold-stage feature. */
  monthlyPipeline: MonthlyPipelinePoint[];
  /** Per-agent revenue/offer-count breakdown, clinic-wide — only ever
   * populated for an ADMIN caller (see `getClinicAnalytics`); an AGENT
   * always gets `[]` here, since the whole point is that they don't get to
   * see the rest of the clinic's numbers, broken down by colleague or
   * otherwise. */
  agentPerformance: AgentPerformancePoint[];
}

const ALL_STATUSES: PlanStatus[] = [PlanStatus.DRAFT, PlanStatus.SENT, PlanStatus.ACCEPTED, PlanStatus.DECLINED, PlanStatus.EXPIRED];

const EMPTY_ANALYTICS: ClinicAnalytics = {
  clinicName: null,
  totalPlans: 0,
  totalPipelineValueMinor: 0,
  averageDealSizeMinor: 0,
  acceptedCount: 0,
  statusBreakdown: ALL_STATUSES.map((status) => ({ status, count: 0 })),
  monthlyPipeline: [],
  agentPerformance: [],
};

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * KPIs + status distribution for the signed-in user. There's no
 * clinic-selection UI yet (same scaffold-stage constraint as
 * `app/actions/treatments.ts`'s fallback clinic/user), so the clinic comes
 * from looking up the session's own `User` row by email — the real
 * multi-tenant boundary once more than one clinic exists, but already
 * correct today since `resolveFallbackClinicAndUser` ties every saved plan
 * to that same email's user/clinic.
 *
 * RBAC: an ADMIN sees clinic-wide numbers; an AGENT's dashboard reflects
 * only the plans they personally created — `baseWhere` below is spread into
 * every single query so there's exactly one place this scoping is decided,
 * not one `if (role === AGENT)` per query that could individually be
 * forgotten.
 */
export async function getClinicAnalytics(): Promise<ClinicAnalytics> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return EMPTY_ANALYTICS;

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    include: { clinic: true },
  });
  if (!user?.clinicId) return EMPTY_ANALYTICS;

  // SEC-07: `deletedAt: null` excludes soft-deleted plans — without it, a
  // plan an agent just deleted would still count toward every KPI/chart
  // below, which is a visible, confusing regression (delete "works" in
  // History but the totals don't move) now that delete no longer removes
  // the row from Postgres.
  const baseWhere = {
    clinicId: user.clinicId,
    deletedAt: null,
    ...(user.role === UserRole.AGENT ? { userId: user.id } : {}),
  };

  const [totalPlans, pipelineAgg, statusGroups, plansForTrend] = await Promise.all([
    prisma.treatmentPlan.count({ where: baseWhere }),
    prisma.treatmentPlan.aggregate({
      where: baseWhere,
      _sum: { totalMinor: true },
    }),
    prisma.treatmentPlan.groupBy({
      by: ["status"],
      where: baseWhere,
      _count: { _all: true },
    }),
    prisma.treatmentPlan.findMany({
      where: baseWhere,
      select: { createdAt: true, totalMinor: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const totalPipelineValueMinor = pipelineAgg._sum.totalMinor ?? 0;
  const countByStatus = new Map(statusGroups.map((g) => [g.status, g._count._all]));

  const monthTotals = new Map<string, number>();
  for (const plan of plansForTrend) {
    const key = monthKey(plan.createdAt);
    monthTotals.set(key, (monthTotals.get(key) ?? 0) + plan.totalMinor);
  }
  const monthlyPipeline = Array.from(monthTotals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, totalMinor]) => ({ month, totalMinor }));

  // Admin-only: revenue/offer-count grouped by the agent who created each
  // plan, across the whole clinic (deliberately `clinicId` alone, not
  // `baseWhere` — an ADMIN's `baseWhere` is already clinic-only, but being
  // explicit here means this block reads correctly on its own instead of
  // depending on knowing what `baseWhere` resolves to for this role).
  let agentPerformance: AgentPerformancePoint[] = [];
  if (user.role === UserRole.ADMIN) {
    const grouped = await prisma.treatmentPlan.groupBy({
      by: ["userId"],
      where: { clinicId: user.clinicId, deletedAt: null },
      _sum: { totalMinor: true },
      _count: { _all: true },
    });

    const agentUsers = await prisma.user.findMany({
      where: { id: { in: grouped.map((g) => g.userId) } },
      select: { id: true, name: true, email: true },
    });
    const agentById = new Map(agentUsers.map((agentUser) => [agentUser.id, agentUser]));

    agentPerformance = grouped
      .map((g) => {
        const agentUser = agentById.get(g.userId);
        return {
          userId: g.userId,
          name: agentUser?.name || agentUser?.email || "Unknown",
          totalPlans: g._count._all,
          totalRevenueMinor: g._sum.totalMinor ?? 0,
        };
      })
      .sort((a, b) => b.totalRevenueMinor - a.totalRevenueMinor);
  }

  return {
    clinicName: user.clinic?.name ?? null,
    totalPlans,
    totalPipelineValueMinor,
    averageDealSizeMinor: totalPlans > 0 ? Math.round(totalPipelineValueMinor / totalPlans) : 0,
    acceptedCount: countByStatus.get(PlanStatus.ACCEPTED) ?? 0,
    // Every status is represented, even at 0 — so the chart's bars/labels
    // are stable instead of appearing and disappearing as data changes.
    statusBreakdown: ALL_STATUSES.map((status) => ({ status, count: countByStatus.get(status) ?? 0 })),
    monthlyPipeline,
    agentPerformance,
  };
}
