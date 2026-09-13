"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { useOfferStore } from "@/lib/store/offer-store";
import { OfferBuilder } from "@/components/offer/OfferBuilder";
import type { TreatmentPlanDetail } from "@/app/actions/treatments";

// See `app/(protected)/create/page.tsx` for why this falls back to
// `useEffect` outside the browser: `/create/[id]` runs through React's
// server renderer too, and a plain layout effect there would warn.
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface ResumeOfferLoaderProps {
  plan: NonNullable<TreatmentPlanDetail>;
}

/**
 * Hydrates the Zustand store from a saved plan, then renders the normal
 * builder. `OfferBuilder`'s `PatientForm` captures `defaultValues: patient`
 * once at mount, so it must never mount before the store holds this plan's
 * data — `loadedPlanId` gates the child tree behind that load instead of
 * loading directly in the render body: it's set from a layout effect,
 * which (in the browser) commits and fires *before* the browser paints, so
 * nothing ever paints `OfferBuilder` against a not-yet-loaded store — the
 * same guarantee the previous render-time ref mutation gave, without
 * reading or writing a ref during render. Depending on `plan` (not just
 * `plan.id`) also means navigating straight from one resumed plan to
 * another re-triggers the load correctly.
 */
export function ResumeOfferLoader({ plan }: ResumeOfferLoaderProps) {
  const loadTreatmentPlan = useOfferStore((s) => s.loadTreatmentPlan);
  const [loadedPlanId, setLoadedPlanId] = useState<string | null>(null);

  useIsomorphicLayoutEffect(() => {
    loadTreatmentPlan(plan);
    setLoadedPlanId(plan.id);
  }, [plan, loadTreatmentPlan]);

  if (loadedPlanId !== plan.id) return null;

  return <OfferBuilder />;
}
