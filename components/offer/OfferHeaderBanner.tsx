"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter } from "next-intl";
import { useOfferStore } from "@/lib/store/offer-store";
import { saveTreatmentPlan } from "@/app/actions/treatments";
import { exportOfferPdf } from "@/lib/pdf/export-client";
import { PdfLanguagePicker } from "@/components/offer/PdfLanguagePicker";

const CLINIC_NAME = "EUROPE DENTAL CLINIC";

function Diamond() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M12 3 4 9l8 12 8-12-8-6Z" />
      <path d="M4 9h16" />
      <path d="M12 3 9 9l3 12 3-12-3-6" />
    </svg>
  );
}

function SaveIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
      <path d="M17 21v-8H7v8" />
      <path d="M7 3v5h8" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 21h16" />
    </svg>
  );
}

type SaveState = "idle" | "saving" | "saved" | "error";
type ExportState = "idle" | "exporting" | "error";

export function OfferHeaderBanner() {
  const format = useFormatter();
  // The PDF's language is a per-offer choice (components/offer/
  // PdfLanguagePicker.tsx), not the agent's own UI language — see
  // lib/store/offer-store.ts's `pdfLocale` field.
  const pdfLocale = useOfferStore((s) => s.pdfLocale);
  const patient = useOfferStore((s) => s.patient);
  const currency = useOfferStore((s) => s.currency);
  const headlineDiscountPercent = useOfferStore((s) => s.headlineDiscountPercent);
  const visits = useOfferStore((s) => s.visits);
  const teeth = useOfferStore((s) => s.teeth);
  const media = useOfferStore((s) => s.media);
  const agentName = useOfferStore((s) => s.agentName);
  const doctorName = useOfferStore((s) => s.doctorName);
  const doctorId = useOfferStore((s) => s.doctorId);
  const hospitalId = useOfferStore((s) => s.hospitalId);
  const bankAccountId = useOfferStore((s) => s.bankAccountId);

  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [exportState, setExportState] = useState<ExportState>("idle");

  // Agent Speed & Performance Metrics — read straight off the URL rather
  // than threading a new field through `offer-store.ts`: `/create?leadId=`
  // (app/[locale]/(protected)/create/page.tsx) is the only place this ever
  // arrives, and it never changes for the lifetime of one Offer Builder
  // session, so there's nothing here that needs to be persisted state.
  const searchParams = useSearchParams();
  const leadId = searchParams.get("leadId") ?? undefined;

  const patientName = `${patient.firstName} ${patient.lastName}`.trim() || "—";
  const generatedDate = format.dateTime(new Date(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const rows = [
    ["Prepared for", patientName],
    ["Date of preparation", generatedDate],
  ] as const;

  const handleSave = async () => {
    setSaveState("saving");
    const result = await saveTreatmentPlan({
      patient,
      currency,
      headlineDiscountPercent,
      visits,
      teeth: Object.values(teeth),
      pdfLocale,
      doctorId,
      hospitalId,
      bankAccountId,
      leadId,
    });
    if ("error" in result) {
      setSaveState("error");
      window.setTimeout(() => setSaveState("idle"), 2800);
      return;
    }
    setSaveState("saved");
    window.setTimeout(() => setSaveState("idle"), 2200);
  };

  const handleExport = async () => {
    setExportState("exporting");
    try {
      await exportOfferPdf({
        clinicName: "Europe Dental Clinic",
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
      setExportState("idle");
    } catch {
      setExportState("error");
      window.setTimeout(() => setExportState("idle"), 2800);
    }
  };

  return (
    <header className="relative overflow-hidden bg-[linear-gradient(155deg,#12325C_0%,#0B1F3A_52%,#071427_100%)] px-6 py-10 sm:px-12 sm:py-11">
      <div className="pointer-events-none absolute -right-24 -top-36 h-[360px] w-[360px] rounded-full bg-[radial-gradient(circle_at_30%_30%,rgba(200,169,106,.28),transparent_68%)]" />
      <div className="pointer-events-none absolute -bottom-44 -left-16 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.07),transparent_70%)]" />

      <div className="relative flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-[18px] border border-gold-400/50 bg-[linear-gradient(160deg,rgba(200,169,106,.22),rgba(200,169,106,.04))] text-gold-300">
            <Diamond />
          </span>
          <span className="flex flex-col gap-1.5">
            <span className="text-[19px] font-extrabold uppercase tracking-[.22em] text-white">{CLINIC_NAME}</span>
            <span className="text-[10px] font-semibold uppercase tracking-[.42em] text-gold-300/90">
              EUROPE DENTAL CLINIC
            </span>
          </span>
        </div>
        <div className="flex flex-col items-end gap-2.5">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.07] px-4 py-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-mint-300" />
            <span className="text-[11px] font-semibold uppercase tracking-[.16em] text-white/80">Personalised care proposal</span>
          </span>
          <PdfLanguagePicker />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              disabled={exportState === "exporting"}
              className="inline-flex items-center gap-2 rounded-full border border-gold-400/50 bg-[linear-gradient(160deg,rgba(200,169,106,.22),rgba(200,169,106,.06))] px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.14em] text-gold-300 transition hover:bg-[linear-gradient(160deg,rgba(200,169,106,.32),rgba(200,169,106,.1))] disabled:opacity-50"
            >
              <DownloadIcon />
              {exportState === "exporting" ? "Exporting…" : exportState === "error" ? "Export failed" : "Export PDF"}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saveState === "saving"}
              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[.08] px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.14em] text-white transition hover:bg-white/[.14] disabled:opacity-50"
            >
              <SaveIcon />
              {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Save failed" : "Save Treatment"}
            </button>
          </div>
          <span className="text-xs font-medium text-white/50">Valid 30 days from issue</span>
        </div>
      </div>

      <div className="relative mt-10 flex flex-wrap items-end justify-between gap-7">
        <div className="flex flex-col gap-3">
          <h1 className="m-0 text-[clamp(38px,5vw,62px)] font-black uppercase leading-[.94] tracking-[-.02em] text-white">
            Treatment
            <br />
            Plan
          </h1>
          <div className="flex items-center gap-3">
            <span className="h-0.5 w-11 bg-[linear-gradient(90deg,#C8A96A,transparent)]" />
            <span className="text-[13px] font-semibold uppercase tracking-[.2em] text-gold-300">
              Implantology &amp; Full Restoration
            </span>
          </div>
        </div>
        <dl className="flex min-w-[260px] flex-col gap-3">
          {rows.map(([label, value], i) => (
            <div
              key={label}
              className={`flex justify-between gap-6 ${i < rows.length - 1 ? "border-b border-white/15 pb-2.5" : ""}`}
            >
              <dt className="text-[11px] font-semibold uppercase tracking-[.16em] text-white/50">{label}</dt>
              <dd className="m-0 text-sm font-bold text-white">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </header>
  );
}
