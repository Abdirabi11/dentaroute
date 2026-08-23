"use client";

import { useState } from "react";
import { DentalChartSvg } from "@/components/dental-chart/DentalChartSvg";
import { PatientForm } from "@/components/offer/PatientForm";
import { ToothEditor } from "@/components/offer/ToothEditor";
import { PricingSummary } from "@/components/offer/PricingSummary";
import { useOfferStore } from "@/lib/store/offer-store";

export function OfferBuilder() {
  const teeth = useOfferStore((s) => s.teeth);
  const toggleTooth = useOfferStore((s) => s.toggleTooth);
  const patient = useOfferStore((s) => s.patient);
  const currency = useOfferStore((s) => s.currency);
  const headlineDiscountPercent = useOfferStore((s) => s.headlineDiscountPercent);
  const visits = useOfferStore((s) => s.visits);

  const [selectedFdi, setSelectedFdi] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleToothClick = (fdiNumber: number) => {
    if (!teeth[fdiNumber]) {
      toggleTooth(fdiNumber);
    }
    setSelectedFdi(fdiNumber);
  };

  const handleExportPdf = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      const response = await fetch("/api/offer/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicName: "Aurelia Dental Studio",
          patient,
          currency,
          headlineDiscountPercent,
          visits,
          teeth: Object.values(teeth),
        }),
      });

      if (!response.ok) {
        throw new Error(`Export failed (${response.status})`);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${patient.lastName || "patient"}-treatment-offer.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="grid w-full max-w-6xl grid-cols-1 gap-8 lg:grid-cols-3">
      <div className="lg:col-span-2 space-y-6">
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Patient
          </h2>
          <PatientForm />
        </section>

        <section className="flex flex-col items-center">
          <h2 className="mb-3 self-start text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Dental Chart
          </h2>
          <DentalChartSvg teeth={teeth} onToothClick={handleToothClick} selectedFdiNumber={selectedFdi} />
        </section>
      </div>

      <div className="space-y-6">
        <section className="rounded border border-zinc-200 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Selected Tooth
          </h2>
          {selectedFdi ? <ToothEditor fdiNumber={selectedFdi} /> : (
            <p className="text-sm text-zinc-500">Click a tooth on the chart to edit it.</p>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Pricing
          </h2>
          <PricingSummary />
        </section>

        <button
          type="button"
          onClick={handleExportPdf}
          disabled={isExporting}
          className="w-full rounded bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
        >
          {isExporting ? "Generating…" : "Export Offer PDF"}
        </button>
        {exportError ? <p className="text-xs text-red-600">{exportError}</p> : null}
      </div>
    </div>
  );
}
