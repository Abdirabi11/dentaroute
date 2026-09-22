"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { formatMinor } from "@/lib/pricing";
import type { LeadDetailDto } from "@/app/actions/leads";

/**
 * `patientId === null` -> empty state only, per this task's own explicit
 * instruction not to build the convert-to-patient flow yet. The
 * `/create?patientId=...` link is exactly that — a link — since `/create`
 * itself is guarded (this task's own CRITICAL GUARDRAIL) and out of scope
 * to touch or verify here.
 */
export function LeadOffersTab({ lead }: { lead: LeadDetailDto }) {
  const format = useFormatter();
  const t = useTranslations("Leads.offersTab");
  const tStatus = useTranslations("PlanStatus");
  const planStatusLabel: Record<string, string> = {
    DRAFT: tStatus("DRAFT"),
    SENT: tStatus("SENT"),
    ACCEPTED: tStatus("ACCEPTED"),
    DECLINED: tStatus("DECLINED"),
    EXPIRED: tStatus("EXPIRED"),
  };

  if (!lead.patient) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("convertFirst")}</span>
      </div>
    );
  }

  const { patient } = lead;

  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-500">
          {t("offersFor", { count: patient.treatmentPlans.length, name: patient.fullName })}
        </span>
        <Link
          href={`/create?patientId=${patient.id}`}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("newOffer")}
        </Link>
      </div>

      {patient.treatmentPlans.length === 0 ? (
        <p className="text-sm text-slate-400">{t("noOffers")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {patient.treatmentPlans.map((plan) => (
            <li key={plan.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
              <div className="flex flex-col">
                <span className="text-sm font-bold text-navy-800">{plan.title}</span>
                <span className="text-xs text-slate-400">
                  {format.dateTime(new Date(plan.createdAt), { dateStyle: "medium" })} · {planStatusLabel[plan.status] ?? plan.status}
                </span>
              </div>
              <span className="text-sm font-extrabold text-navy-800 tabular-nums">{formatMinor(plan.totalMinor, plan.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
