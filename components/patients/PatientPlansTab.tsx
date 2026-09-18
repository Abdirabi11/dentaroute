"use client";

import Link from "next/link";
import { useFormatter } from "next-intl";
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

  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-500">
          {plans.length} plan{plans.length === 1 ? "" : "s"}
        </span>
        <Link
          href={`/create?patientId=${patientId}`}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          + New Plan
        </Link>
      </div>

      {plans.length === 0 ? (
        <p className="text-sm text-slate-400">No treatment plans yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {plans.map((plan) => (
            <li key={plan.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
              <div className="flex flex-col">
                <span className="text-sm font-bold text-navy-800">{plan.title}</span>
                <span className="text-xs text-slate-400">
                  {format.dateTime(new Date(plan.createdAt), { dateStyle: "medium" })} · {plan.status}
                  {plan.validUntil ? ` · Valid until ${format.dateTime(new Date(plan.validUntil), { dateStyle: "medium" })}` : ""}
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
