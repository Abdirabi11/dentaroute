"use client";

import { useEffect, useState } from "react";
import { getCatalogItems } from "@/app/actions/catalog";
import { getClinicSettings } from "@/app/actions/settings";
import { RealisticChart } from "@/components/offer/RealisticChart";
import { CoverSection } from "@/components/offer/CoverSection";
import { OfferHeaderBanner } from "@/components/offer/OfferHeaderBanner";
import { PatientForm } from "@/components/offer/PatientForm";
import { PatientRecords } from "@/components/offer/PatientRecords";
import { RecommendedServices } from "@/components/offer/RecommendedServices";
import { ToothEditor } from "@/components/offer/ToothEditor";
import { VisitPricingTable } from "@/components/offer/VisitPricingTable";
import { PricingSummary } from "@/components/offer/PricingSummary";
import { TreatmentAssignments } from "@/components/offer/TreatmentAssignments";
import { BeforeAfterGallery, AccommodationGallery, VipInclusions, PaymentPolicy, AnimationCta } from "@/components/offer/MarketingBlocks";
import { useOfferStore } from "@/lib/store/offer-store";
import { exportOfferPdf } from "@/lib/pdf/export-client";

const SECTION_LABEL = "mb-3 text-xs font-semibold uppercase tracking-widest text-zinc-400";

export function OfferBuilder() {
  // The PDF's language is a per-offer choice (PdfLanguagePicker below), not
  // the agent's own UI language — see lib/store/offer-store.ts's
  // `pdfLocale` field.
  const pdfLocale = useOfferStore((s) => s.pdfLocale);
  const patient = useOfferStore((s) => s.patient);
  const currency = useOfferStore((s) => s.currency);
  const headlineDiscountPercent = useOfferStore((s) => s.headlineDiscountPercent);
  const visits = useOfferStore((s) => s.visits);
  const addVisit = useOfferStore((s) => s.addVisit);
  const teeth = useOfferStore((s) => s.teeth);
  const media = useOfferStore((s) => s.media);
  const agentName = useOfferStore((s) => s.agentName);
  const doctorName = useOfferStore((s) => s.doctorName);
  const doctorId = useOfferStore((s) => s.doctorId);
  const hospitalId = useOfferStore((s) => s.hospitalId);
  const bankAccountId = useOfferStore((s) => s.bankAccountId);
  const setCatalogItems = useOfferStore((s) => s.setCatalogItems);
  const setAgentName = useOfferStore((s) => s.setAgentName);
  const setDoctorName = useOfferStore((s) => s.setDoctorName);

  // Shown on the cover and header; empty until the settings below load.
  const [clinicName, setClinicName] = useState("");
  const [selectedFdi, setSelectedFdi] = useState<number>(11);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Both the new-offer (`/create`) and resume-editing (`/create/[id]`) flows
  // render this same component, so fetching once here — rather than in each
  // page — covers the whole builder. Best-effort: if this fails, the catalog
  // `<select>` in ToothEditor.tsx just shows no items, same as a brand-new
  // clinic with an empty catalog — never blocks the builder from working.
  useEffect(() => {
    getCatalogItems()
      .then(setCatalogItems)
      .catch(() => {});
  }, [setCatalogItems]);

  // SAAS-04: `agentName`/`doctorName` here used to be edited directly on
  // the Settings page (a `useOfferStore` binding, persisted to this one
  // browser's `localStorage`) — that page now edits the clinic's real
  // settings in Postgres instead (app/actions/settings.ts), so nothing
  // writes these two store fields anymore without this. Seeding them from
  // `getClinicSettings()` on mount keeps `CoverSection.tsx`'s live preview
  // showing the same attribution the PDF export routes now independently
  // read fresh from the database at export time, rather than leaving both
  // permanently stuck on `initialState`'s static defaults. Best-effort,
  // same reasoning as the catalog fetch above: a failure here just leaves
  // the preview on its defaults, never blocks the builder from working.
  useEffect(() => {
    getClinicSettings()
      .then((settings) => {
        setClinicName(settings.name);
        setAgentName(settings.agentName);
        setDoctorName(settings.doctorName ?? "");
      })
      .catch(() => {});
  }, [setAgentName, setDoctorName]);

  const handleAddVisit = () => addVisit(`Visit ${visits.length + 1}`);

  const handleExportPdf = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      // SAAS-04: `clinicName`/`agentName`/`doctorName` still have to be
      // sent (offerRequestSchema requires `clinicName`), but
      // app/api/offer/pdf/route.tsx no longer trusts any of the three —
      // it overwrites them with the clinic's real settings from Postgres.
      await exportOfferPdf({
        clinicName: clinicName || "Clinic",
        agentName,
        doctorName,
        patient,
        currency,
        headlineDiscountPercent,
        visits,
        teeth: Object.values(teeth),
        media,
        locale: pdfLocale,
        doctorId,
        hospitalId,
        bankAccountId,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <main className="flex min-h-screen w-full flex-col items-center bg-[#EEF2F7]">
      <CoverSection clinicName={clinicName} />

      <div className="flex w-full flex-col items-center gap-7 px-4 pb-20 pt-8 sm:px-6">
        <div className="w-full max-w-[1080px] overflow-hidden rounded-4xl shadow-lux">
          <OfferHeaderBanner clinicName={clinicName} />
          <PatientForm />
        </div>

        <RecommendedServices />

        <div className="w-full max-w-[1080px]">
          <PatientRecords />
        </div>

        <div className="grid w-full max-w-[1080px] grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <RealisticChart selectedFdi={selectedFdi} onSelectTooth={setSelectedFdi} />
          </div>

          <div className="rounded-4xl bg-white p-6 shadow-card">
            <h2 className={SECTION_LABEL}>Selected Tooth</h2>
            <ToothEditor key={selectedFdi} fdiNumber={selectedFdi} />
          </div>
        </div>

        <div className="flex w-full max-w-[1080px] flex-col gap-6">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Treatment Schedule</h2>
            <button
              type="button"
              onClick={handleAddVisit}
              className="rounded-full border border-navy-800/20 bg-white px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.14em] text-navy-800 shadow-sm transition hover:bg-navy-50"
            >
              + Add visit
            </button>
          </div>
          {visits.map((visit) => (
            <VisitPricingTable key={visit.visitNumber} visit={visit} />
          ))}
          <TreatmentAssignments />
          <PricingSummary />
        </div>

        <div className="w-full max-w-[1080px]">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting}
            className="w-full rounded-full bg-navy-800 px-6 py-4 text-sm font-bold uppercase tracking-[.14em] text-white shadow-lux transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
          >
            {isExporting ? "Generating…" : "Export Treatment Plan PDF"}
          </button>
          {exportError ? <p className="mt-2 text-center text-xs text-red-600">{exportError}</p> : null}
        </div>

        <div className="w-full max-w-[1080px]">
          <BeforeAfterGallery />
        </div>

        <div className="w-full max-w-[1080px]">
          <AccommodationGallery />
        </div>

        <div className="grid w-full max-w-[1080px] gap-6 lg:grid-cols-[1.15fr_.85fr] lg:items-start">
          <VipInclusions />
          <div className="flex flex-col gap-6">
            <PaymentPolicy />
            <AnimationCta />
          </div>
        </div>
      </div>
    </main>
  );
}
