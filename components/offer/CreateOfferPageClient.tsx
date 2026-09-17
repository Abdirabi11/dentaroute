"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useOfferStore } from "@/lib/store/offer-store";
import { OfferBuilder } from "@/components/offer/OfferBuilder";
import { generateCaseId } from "@/lib/case-id";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";
import type { PrehydrationData } from "@/app/actions/treatments";

// `useLayoutEffect` warns ("does nothing on the server") wherever a
// component runs through React's server renderer — which includes this
// page's build-time static prerender, not just a traditional SSR request.
// Falling back to `useEffect` there is a no-op either way (Next's prerender
// pass has no real session to reset), while the browser still gets the
// synchronous, pre-paint firing that avoids a blank first frame.
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface CreateOfferPageClientProps {
  /** Pre-fetched server-side from `?patientId=`/`?leadId=`
   * (CreateOfferPage, the Server Component this renders under) — `null`
   * for a plain `/create` visit with neither param, in which case this
   * behaves exactly as it did before the CRM bridge existed. */
  prehydration: PrehydrationData | null;
}

/**
 * Wipes the store back to a fresh slate every time `/create` is visited,
 * then — when the agent arrived via `?patientId=`/`?leadId=` (the Convert
 * page's "Create Offer" button, or a link from a Lead's Services tab) —
 * immediately overlays the pre-fetched CRM data on top of that fresh
 * slate, so the Offer Builder opens already knowing who the patient is and
 * what services they were interested in.
 *
 * Always resetting first, unconditionally, is what makes this safe:
 * `/create` (unlike `/create/[id]`) has never been a "resume my last
 * draft" URL — every plain visit already wiped whatever was there before
 * prehydration existed. `skipHydration: true` on the store (see
 * lib/store/offer-store.ts's own note) means nothing auto-restores from
 * `localStorage` on mount either, so there's no in-progress, unsaved draft
 * this effect could silently clobber — the only state that exists when
 * this runs is whatever `reset()` just produced, in *this* tab, on *this*
 * page load. A concurrent, unsaved draft in another tab is unaffected: its
 * own in-memory store already loaded before this tab's `persist` write
 * lands, and it can't resume this tab's session (no id yet) either way.
 *
 * `PatientForm` (a child of `OfferBuilder`) initializes react-hook-form
 * with `defaultValues: patient` captured once at mount, so `OfferBuilder`
 * must never mount before the store it reads from already holds its final
 * values — `ready` gates the child tree behind this whole effect (reset +
 * prehydration + case id + pdf locale) for exactly that reason, via a
 * layout effect that (in the browser) commits before paint.
 */
export function CreateOfferPageClient({ prehydration }: CreateOfferPageClientProps) {
  const reset = useOfferStore((s) => s.reset);
  const setPatient = useOfferStore((s) => s.setPatient);
  const setPdfLocale = useOfferStore((s) => s.setPdfLocale);
  const setRecommendedCatalogItemIds = useOfferStore((s) => s.setRecommendedCatalogItemIds);
  // The agent's own UI language — seeded as the *default* PDF language for
  // a brand-new offer only (PdfLanguagePicker then makes it a freely
  // overridable, per-offer choice from here). Resuming a saved offer never
  // runs this effect — `ResumeOfferLoader`'s `loadTreatmentPlan` sets
  // `pdfLocale` from the plan's own saved value instead, so a Turkish agent
  // reopening an Arabic offer still sees Arabic, not their own UI language.
  const uiLocale = useLocale();
  const [ready, setReady] = useState(false);

  useIsomorphicLayoutEffect(() => {
    reset();
    setPatient({ caseId: generateCaseId(), ...prehydration?.patient });
    if (prehydration && prehydration.recommendedCatalogItemIds.length > 0) {
      setRecommendedCatalogItemIds(prehydration.recommendedCatalogItemIds);
    }
    setPdfLocale(uiLocale as PdfLocale);
    setReady(true);
  }, [reset, setPatient, setPdfLocale, setRecommendedCatalogItemIds, prehydration, uiLocale]);

  if (!ready) return null;

  return <OfferBuilder />;
}
