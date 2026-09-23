"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { submitPlanDecision } from "@/app/actions/portal";
import { formatMinor } from "@/lib/pricing";
import type { Currency } from "@/lib/types";

export interface PortalOfferPlan {
  id: string;
  title: string;
  status: string;
  currency: string;
  totalMinor: number;
}

const DECLINE_REASON_OPTIONS = ["TOO_EXPENSIVE", "NEED_MORE_TIME", "SECOND_OPINION", "CHOSE_ANOTHER_CLINIC", "OTHER"] as const;
type DeclineReasonOption = (typeof DECLINE_REASON_OPTIONS)[number];

/**
 * Task 4.4, Step 3 — the patient's own accept/decline for a `SENT` offer.
 * Buttons only render for a plan currently `SENT` — the same state
 * `submitPlanDecision` (lib/services/portal.ts) independently re-checks
 * before writing anything, so hiding the buttons here is a UX convenience,
 * never the only thing enforcing it. A decline additionally requires a
 * reason (a fixed list, with "Other" opening a free-text field) before it
 * can be confirmed — captured as `declineReason` on the immutable
 * `PlanDecision` row, not left as a bare status flip the way Task 4.3's
 * earlier `updatePortalOfferStatus` did.
 *
 * Calls `router.refresh()` on success (same pattern `PortalMedicalForm`
 * uses) rather than mutating local state — once the Server Component
 * re-fetches, a no-longer-`SENT` plan simply stops rendering its buttons.
 */
export function PortalOfferList({ token, plans }: { token: string; plans: PortalOfferPlan[] }) {
  const t = useTranslations("Portal");
  // `plan.status` is a plain `string` here (`PortalOfferPlan`), not a
  // literal union, so this is a literal-key lookup map with a raw
  // fallback — same shape `PatientPlansTab.tsx`'s own `statusLabel`
  // already uses for the identical "raw DB string vs. typed translation
  // function" mismatch.
  const planStatusT = useTranslations("PlanStatus");
  const statusLabel: Record<string, string> = {
    DRAFT: planStatusT("DRAFT"),
    SENT: planStatusT("SENT"),
    ACCEPTED: planStatusT("ACCEPTED"),
    DECLINED: planStatusT("DECLINED"),
    EXPIRED: planStatusT("EXPIRED"),
  };
  const router = useRouter();
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);
  const [decliningPlanId, setDecliningPlanId] = useState<string | null>(null);
  const [declineReasonOption, setDeclineReasonOption] = useState<DeclineReasonOption>("TOO_EXPENSIVE");
  const [declineReasonText, setDeclineReasonText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const declineReasonOptionLabel: Record<DeclineReasonOption, string> = {
    TOO_EXPENSIVE: t("declineReasonTooExpensive"),
    NEED_MORE_TIME: t("declineReasonNeedMoreTime"),
    SECOND_OPINION: t("declineReasonSecondOpinion"),
    CHOSE_ANOTHER_CLINIC: t("declineReasonChoseAnotherClinic"),
    OTHER: t("declineReasonOther"),
  };

  const runDecision = (planId: string, decision: "ACCEPTED" | "DECLINED", declineReason?: string) => {
    setError(null);
    setPendingPlanId(planId);
    startTransition(async () => {
      const result = await submitPlanDecision({ token, planId, decision, declineReason });
      if ("error" in result) {
        setError(result.error);
        setPendingPlanId(null);
        return;
      }
      router.refresh();
    });
  };

  const handleAccept = (planId: string) => runDecision(planId, "ACCEPTED");

  const openDeclinePanel = (planId: string) => {
    setError(null);
    setDeclineReasonOption("TOO_EXPENSIVE");
    setDeclineReasonText("");
    setDecliningPlanId(planId);
  };

  const confirmDecline = (planId: string) => {
    const reason =
      declineReasonOption === "OTHER" ? declineReasonText.trim() || declineReasonOptionLabel.OTHER : declineReasonOptionLabel[declineReasonOption];
    runDecision(planId, "DECLINED", reason);
    setDecliningPlanId(null);
  };

  if (plans.length === 0) {
    return <p className="text-sm text-slate-400">{t("plansEmptyState")}</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
      <ul className="flex flex-col gap-2">
        {plans.map((plan) => {
          const isThisPlanPending = isPending && pendingPlanId === plan.id;
          const isDeclining = decliningPlanId === plan.id;
          return (
            <li key={plan.id} className="flex flex-col gap-3 rounded-lg border border-slate-200 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-navy-800">{plan.title}</span>
                  <span className="text-xs text-slate-400">{statusLabel[plan.status] ?? plan.status}</span>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-navy-800 tabular-nums">
                  {formatMinor(plan.totalMinor, plan.currency as Currency)}
                </span>
              </div>

              {plan.status === "SENT" && !isDeclining ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleAccept(plan.id)}
                    disabled={isThisPlanPending}
                    className="rounded-full bg-navy-800 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("acceptOffer")}
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeclinePanel(plan.id)}
                    disabled={isThisPlanPending}
                    className="rounded-full border border-red-300 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("declineOffer")}
                  </button>
                </div>
              ) : null}

              {plan.status === "SENT" && isDeclining ? (
                <div className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
                  <label htmlFor={`decline-reason-${plan.id}`} className="text-xs font-bold uppercase tracking-[.1em] text-slate-500">
                    {t("declineReasonLabel")}
                  </label>
                  <select
                    id={`decline-reason-${plan.id}`}
                    value={declineReasonOption}
                    onChange={(e) => setDeclineReasonOption(e.target.value as DeclineReasonOption)}
                    disabled={isThisPlanPending}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25"
                  >
                    {DECLINE_REASON_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {declineReasonOptionLabel[option]}
                      </option>
                    ))}
                  </select>
                  {declineReasonOption === "OTHER" ? (
                    <textarea
                      value={declineReasonText}
                      onChange={(e) => setDeclineReasonText(e.target.value)}
                      disabled={isThisPlanPending}
                      rows={2}
                      placeholder={t("declineReasonOtherPlaceholder")}
                      className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25"
                    />
                  ) : null}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => confirmDecline(plan.id)}
                      disabled={isThisPlanPending}
                      className="rounded-full bg-red-600 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("declineReasonConfirm")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecliningPlanId(null)}
                      disabled={isThisPlanPending}
                      className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("declineReasonCancel")}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
