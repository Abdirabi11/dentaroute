import { prisma } from "@/lib/db";
import { getClinicCurrentMonthBoundaries } from "@/lib/datetime";
import { convertMinor } from "@/lib/fx";
import type { Channel } from "./router";

/* -------------------------------------------------------------------------
 * Monthly messaging budget (plan-phase4.md §4.1 guard rail): a cap per
 * clinic per calendar month (clinic-local). At 80% an admin is warned; at
 * 100% non-urgent sends are held as `BLOCKED_BY_BUDGET` instead of sent —
 * a visible ledger row, never a silent drop. High-urgency sends (e.g. the
 * 2-hour appointment reminder) still go out.
 *
 * There's no per-clinic budget setting yet, so every clinic uses
 * `CLINIC_MONTHLY_MESSAGE_BUDGET`.
 * ---------------------------------------------------------------------- */

export const CLINIC_MONTHLY_MESSAGE_BUDGET = { amountMinor: 50_000, currency: "GBP" } as const; // £500.00
const WARN_RATIO = 0.8;

/** Rough per-message cost, in budget-currency minor units, for sends whose
 * provider didn't report a cost (none of the current providers do at send
 * time). Without it the spend total would stay at zero and the cap would
 * never trigger. Tune against real invoices. */
const ESTIMATED_COST_MINOR: Record<Channel, number> = {
  whatsapp: 5,
  sms: 6,
  email: 0,
};

/** Statuses that mean the message actually went out (and was billed). */
const BILLED_STATUSES = ["SENT", "DELIVERED", "READ"] as const;

export interface BudgetState {
  spentMinor: number;
  limitMinor: number;
  currency: string;
  exceeded: boolean;
}

export async function getMonthlyBudgetState(clinicId: string, now: Date = new Date()): Promise<BudgetState> {
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { timezone: true } });
  const month = getClinicCurrentMonthBoundaries(clinic.timezone, now);
  const where = { clinicId, status: { in: [...BILLED_STATUSES] }, sentAt: { gte: month.start, lt: month.end } };

  const [reported, unreported] = await Promise.all([
    prisma.outboundMessage.groupBy({
      by: ["costCurrency"],
      where: { ...where, costMinor: { not: null } },
      _sum: { costMinor: true },
    }),
    prisma.outboundMessage.groupBy({
      by: ["channel"],
      where: { ...where, costMinor: null },
      _count: { _all: true },
    }),
  ]);

  const budgetCurrency = CLINIC_MONTHLY_MESSAGE_BUDGET.currency;
  let spentMinor = 0;
  for (const row of reported) {
    spentMinor += convertMinor(row._sum.costMinor ?? 0, row.costCurrency ?? budgetCurrency, budgetCurrency);
  }
  for (const row of unreported) {
    spentMinor += (ESTIMATED_COST_MINOR[row.channel as Channel] ?? 0) * row._count._all;
  }

  const limitMinor = CLINIC_MONTHLY_MESSAGE_BUDGET.amountMinor;
  return { spentMinor, limitMinor, currency: budgetCurrency, exceeded: spentMinor >= limitMinor };
}

/**
 * Raises the 80% / 100% alert as an OPEN Task for the clinic's first admin
 * — the app's existing in-app to-do surface, since there's no separate
 * alerting channel. At most one Task per threshold per month.
 */
export async function alertBudgetThresholds(clinicId: string, state: BudgetState, now: Date = new Date()): Promise<void> {
  const ratio = state.spentMinor / state.limitMinor;
  if (ratio < WARN_RATIO) return;
  const threshold = ratio >= 1 ? 100 : 80;

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { timezone: true } });
  const month = getClinicCurrentMonthBoundaries(clinic.timezone, now);
  const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: clinic.timezone }).format(now);
  const title = `Messaging budget ${threshold}% used — ${monthLabel}`;

  const existing = await prisma.task.findFirst({ where: { clinicId, title, createdAt: { gte: month.start, lt: month.end } }, select: { id: true } });
  if (existing) return;

  const admin = await prisma.user.findFirst({ where: { clinicId, role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin) {
    console.error(`[BUDGET] ${title} for clinic ${clinicId}, but no admin to notify`);
    return;
  }

  const spent = (state.spentMinor / 100).toFixed(2);
  const limit = (state.limitMinor / 100).toFixed(2);
  await prisma.task.create({
    data: {
      clinicId,
      title,
      description:
        threshold >= 100
          ? `Estimated messaging spend is ${spent} ${state.currency} of the ${limit} ${state.currency} monthly budget. Non-urgent messages are now held as "blocked by budget" until next month.`
          : `Estimated messaging spend is ${spent} ${state.currency} of the ${limit} ${state.currency} monthly budget.`,
      dueAt: now,
      createdById: admin.id,
      assignedToId: admin.id,
    },
  });
}
