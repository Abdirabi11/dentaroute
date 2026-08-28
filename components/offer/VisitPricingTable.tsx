"use client";

import { useOfferStore } from "@/lib/store/offer-store";
import { formatMinor } from "@/lib/pricing";
import { groupProcedureLineItems, type ProcedureLineItem } from "@/lib/treatment-schedule";
import type { Visit } from "@/lib/types";

// First column widened from a single 2-digit tooth number to a formatted
// tooth-range string (e.g. "11-18, 21-28") — same reasoning as the PDF's
// `colTeeth` (lib/pdf/OfferDocument.tsx).
const GRID = "grid grid-cols-[92px_1fr_48px_96px] gap-3 sm:grid-cols-[120px_1fr_64px_120px] sm:gap-4";

export function VisitPricingTable({ visit }: { visit: Visit }) {
  const teeth = useOfferStore((s) => s.teeth);
  const currency = useOfferStore((s) => s.currency);

  const lineItems: ProcedureLineItem[] = Object.values(teeth).flatMap((tooth) =>
    tooth.procedures
      .filter((p) => p.visitNumber === visit.visitNumber)
      .map((p) => ({ ...p, fdiNumber: tooth.fdiNumber })),
  );

  if (lineItems.length === 0) return null;

  const total = lineItems.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0);
  const groupedRows = groupProcedureLineItems(lineItems);

  return (
    <section className="overflow-hidden rounded-4xl bg-white shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[linear-gradient(120deg,#12325C,#0B1F3A)] px-6 py-5 sm:px-8">
        <div className="flex items-center gap-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold-400/40 bg-gold-400/20 text-sm font-extrabold text-gold-300">
            {String(visit.visitNumber).padStart(2, "0")}
          </span>
          <span className="text-[17px] font-extrabold tracking-[-.01em] text-white">{visit.label}</span>
        </div>
        <span className="text-2xl font-extrabold tabular-nums text-gold-300">
          {formatMinor(total, currency)}
        </span>
      </div>

      <div className="px-6 pb-6 pt-2 sm:px-8">
        <div className={`${GRID} border-b-2 border-navy-800 pb-3 pt-4`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Teeth</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Procedure</span>
          <span className="text-center text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Qty</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Total</span>
        </div>
        {groupedRows.map((row, i) => (
          <div
            key={row.key}
            className={`${GRID} items-center border-b border-slate-100 py-3.5 ${i % 2 ? "bg-[#FAFCFE]" : ""}`}
          >
            <span className="text-[13px] font-bold tabular-nums text-navy-600 [overflow-wrap:anywhere]">
              {row.teethLabel}
            </span>
            <span className="text-sm font-semibold text-slate-900">{row.label}</span>
            <span className="text-center text-[13px] font-semibold tabular-nums text-slate-500">
              {row.quantity} ×
            </span>
            <span className="text-right text-sm font-bold tabular-nums text-navy-800">
              {formatMinor(row.totalMinor, currency)}
            </span>
          </div>
        ))}
        <p className="mt-3 text-[11px] font-medium text-slate-400 [text-wrap:pretty]">
          Grouped by procedure across every charted tooth — remove or reprice an individual item from the tooth chart above.
        </p>
      </div>
    </section>
  );
}
