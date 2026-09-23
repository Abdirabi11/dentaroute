"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { updatePortalOfferStatus } from "@/app/actions/portal";
import { formatMinor } from "@/lib/pricing";
import type { Currency } from "@/lib/types";

export interface PortalOfferPlan {
  id: string;
  title: string;
  status: string;
  currency: string;
  totalMinor: number;
}

/**
 * Task 4.4, Step 3 — the patient's own accept/decline for a `SENT` offer.
 * Buttons only render for a plan currently `SENT` — the same state the
 * server-side `updatePortalOfferStatus` (lib/services/portal.ts)
 * independently re-checks before writing anything, so hiding the buttons
 * here is a UX convenience, never the only thing enforcing it.
 *
 * Calls `router.refresh()` on success (same pattern `PortalMedicalForm`
 * uses) rather than mutating local state — once the Server Component
 * re-fetches, a no-longer-`SENT` plan simply stops rendering its buttons,
 * with no separate client-side truth to keep in sync.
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
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleDecision = (planId: string, status: "ACCEPTED" | "DECLINED") => {
    if (status === "DECLINED" && !window.confirm(t("confirmDecline"))) return;

    setError(null);
    setPendingPlanId(planId);
    startTransition(async () => {
      const result = await updatePortalOfferStatus({ token, planId, status });
      if ("error" in result) {
        setError(result.error);
        setPendingPlanId(null);
        return;
      }
      router.refresh();
    });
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
          return (
            <li key={plan.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-navy-800">{plan.title}</span>
                  <span className="text-xs text-slate-400">{statusLabel[plan.status] ?? plan.status}</span>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-navy-800 tabular-nums">
                  {formatMinor(plan.totalMinor, plan.currency as Currency)}
                </span>
              </div>

              {plan.status === "SENT" ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleDecision(plan.id, "ACCEPTED")}
                    disabled={isThisPlanPending}
                    className="rounded-full bg-navy-800 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("acceptOffer")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(plan.id, "DECLINED")}
                    disabled={isThisPlanPending}
                    className="rounded-full border border-red-300 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("declineOffer")}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
