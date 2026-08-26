"use client";

import { useRef } from "react";
import { useOfferStore } from "@/lib/store/offer-store";
import { OfferBuilder } from "@/components/offer/OfferBuilder";
import type { TreatmentPlanDetail } from "@/app/actions/treatments";

interface ResumeOfferLoaderProps {
  plan: NonNullable<TreatmentPlanDetail>;
}

/**
 * Hydrates the Zustand store from a saved plan, then renders the normal
 * builder. The hydration call happens directly in the render body (guarded
 * by a ref so it only fires once per plan id) rather than in a `useEffect`,
 * so `OfferBuilder` never mounts with stale/empty store state for one frame
 * — this is React's documented pattern for "adjust state when a prop
 * changes," not a side effect smuggled into render.
 */
export function ResumeOfferLoader({ plan }: ResumeOfferLoaderProps) {
  const loadTreatmentPlan = useOfferStore((s) => s.loadTreatmentPlan);
  const loadedPlanId = useRef<string | null>(null);

  if (loadedPlanId.current !== plan.id) {
    loadedPlanId.current = plan.id;
    loadTreatmentPlan(plan);
  }

  return <OfferBuilder />;
}
