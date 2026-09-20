"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { formatMinor } from "@/lib/pricing";
import type { Currency } from "@/lib/types";
import type { PatientTreatmentPlanDto } from "@/app/actions/patients";

/**
 * Task 3.1d, Tab 3 — this patient's treatment plans. "New Plan" links to
 * `/create?patientId=[id]`, the exact pattern already used from the Lead
 * side (components/leads/LeadOffersTab.tsx) — `/create` itself is this
 * task's own CRITICAL GUARDRAIL and stays untouched, out of scope to
 * modify or even inspect here.
 */
export function PatientPlansTab({ patientId, plans }: { patientId: string; plans: PatientTreatmentPlanDto[] }) {
  const format = useFormatter();
  const t = useTranslations("Patients");
  // Reuses the app-wide `PlanStatus` namespace (also backing the History
  // page's own status display) rather than a second copy under `Patients`
  // — `plan.status` is a plain `string` here (`PatientTreatmentPlanDto`),
  // not a literal union, so this is a literal-key lookup map with a raw
  // fallback, same shape as OperationsListTable.tsx's `statusLabel`.
  const planStatus = useTranslations("PlanStatus");
  const statusLabel: Record<string, string> = {
    DRAFT: planStatus("DRAFT"),
    SENT: planStatus("SENT"),
    ACCEPTED: planStatus("ACCEPTED"),
    DECLINED: planStatus("DECLINED"),
    EXPIRED: planStatus("EXPIRED"),
  };

  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-500">{t("plans.countLabel", { count: plans.length })}</span>
        <Link
          href={`/create?patientId=${patientId}`}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("plans.newPlanButton")}
        </Link>
      </div>

      {plans.length === 0 ? (
        <p className="text-sm text-slate-400">{t("plans.emptyState")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {plans.map((plan) => (
            <li key={plan.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
              <div className="flex flex-col">
                <span className="text-sm font-bold text-navy-800">{plan.title}</span>
                <span className="text-xs text-slate-400">
                  {format.dateTime(new Date(plan.createdAt), { dateStyle: "medium" })} · {statusLabel[plan.status] ?? plan.status}
                  {plan.validUntil
                    ? ` · ${t("plans.validUntil", { date: format.dateTime(new Date(plan.validUntil), { dateStyle: "medium" }) })}`
                    : ""}
                </span>
              </div>
              <span className="text-sm font-extrabold text-navy-800 tabular-nums">
                {formatMinor(plan.totalMinor, plan.currency as Currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
