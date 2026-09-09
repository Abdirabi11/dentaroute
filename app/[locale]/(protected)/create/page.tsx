"use client";

import { useEffect, useRef } from "react";
import { useOfferStore } from "@/lib/store/offer-store";
import { OfferBuilder } from "@/components/offer/OfferBuilder";
import { generateCaseId } from "@/lib/case-id";

/**
 * Wipes the store back to a fresh slate every time `/create` (no id) is
 * visited, so a brand-new offer never starts pre-filled with whatever the
 * last session left behind.
 *
 * The reset runs synchronously in the render body — guarded by a ref so it
 * only fires once per mount — rather than in a `useEffect`. `PatientForm`
 * (a child of `OfferBuilder`, off limits per this task's boundary)
 * initializes react-hook-form with `defaultValues: patient` captured once
 * at mount. A `useEffect`-based reset fires *after* `OfferBuilder`'s whole
 * tree — including `PatientForm` — has already mounted and captured the
 * pre-reset (stale) patient as its form defaults, so the store would end up
 * empty but the name/age/etc. inputs would still show the previous
 * session's values. Resetting during render (the same pattern already used
 * in `ResumeOfferLoader.tsx`) guarantees every descendant mounts against
 * the already-reset store instead.
 */
export default function CreateOfferPage() {
  const reset = useOfferStore((s) => s.reset);
  const setPatient = useOfferStore((s) => s.setPatient);
  const hasReset = useRef(false);

  // Guarded by `typeof window` too: this file is prerendered at build time
  // (no browser, no localStorage), and calling `reset()` there would hit
  // Zustand's `persist` middleware trying to write to storage that doesn't
  // exist — harmless (it warns and continues) but noisy in build logs, and
  // pointless since a static prerender pass has no real session to reset.
  if (!hasReset.current && typeof window !== "undefined") {
    hasReset.current = true;
    reset();
  }

  // The Case ID is generated here, separately from `reset()` above, and
  // specifically in an effect rather than that same render-body branch.
  // That branch still runs during the client's *first* render — the exact
  // pass React hydration diffs against the static HTML this page was
  // prerendered into — so anything random assigned there still mismatches.
  // An effect runs strictly after hydration commits, so updating
  // `patient.caseId` here is just a normal post-mount state change, not
  // something hydration compares. `PatientForm`'s Case ID field reads
  // straight from the store (not through react-hook-form) for exactly this
  // reason, so this update is guaranteed to reach the screen.
  useEffect(() => {
    setPatient({ caseId: generateCaseId() });
  }, [setPatient]);

  return <OfferBuilder />;
}
