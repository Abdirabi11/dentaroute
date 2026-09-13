"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useOfferStore } from "@/lib/store/offer-store";
import { OfferBuilder } from "@/components/offer/OfferBuilder";
import { generateCaseId } from "@/lib/case-id";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";

// `useLayoutEffect` warns ("does nothing on the server") wherever a
// component runs through React's server renderer — which includes this
// page's build-time static prerender, not just a traditional SSR request.
// Falling back to `useEffect` there is a no-op either way (Next's prerender
// pass has no real session to reset), while the browser still gets the
// synchronous, pre-paint firing that avoids a blank first frame.
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Wipes the store back to a fresh slate every time `/create` (no id) is
 * visited, so a brand-new offer never starts pre-filled with whatever the
 * last session left behind.
 *
 * `PatientForm` (a child of `OfferBuilder`, off limits per this task's
 * boundary) initializes react-hook-form with `defaultValues: patient`
 * captured once at mount, so `OfferBuilder` must never mount before the
 * store it reads from has already been reset — mounting it a render late
 * would capture the previous session's stale patient as the form's
 * defaults even though the store itself had since gone back to empty.
 * `ready` gates the child tree behind that reset instead: it flips from a
 * layout effect, which (in the browser) commits and fires *before* the
 * browser paints, so nothing ever paints `OfferBuilder` against a
 * not-yet-reset store — the same guarantee the previous render-time ref
 * mutation gave, without mutating anything during render itself. The Case
 * ID is generated in the same effect: unlike the old render-body reset,
 * this whole effect only ever runs post-hydration, so there's no hydration
 * mismatch to keep it separate for.
 */
export default function CreateOfferPage() {
  const reset = useOfferStore((s) => s.reset);
  const setPatient = useOfferStore((s) => s.setPatient);
  const setPdfLocale = useOfferStore((s) => s.setPdfLocale);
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
    setPatient({ caseId: generateCaseId() });
    setPdfLocale(uiLocale as PdfLocale);
    setReady(true);
  }, [reset, setPatient, setPdfLocale, uiLocale]);

  if (!ready) return null;

  return <OfferBuilder />;
}
