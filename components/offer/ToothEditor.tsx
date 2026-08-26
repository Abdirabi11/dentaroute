"use client";

import { useOfferStore } from "@/lib/store/offer-store";
import { formatMinor } from "@/lib/pricing";
import { FIELD_LABEL } from "@/components/offer/ui";
import { PROCEDURE_LABELS } from "@/lib/procedure-labels";
import { PROCEDURE_TYPE_TO_VISUAL_TYPE } from "@/lib/catalog-visual-types";
import {
  DECAY_CORE_FILL,
  DECAY_CORE_STROKE,
  FRACTURE_CHIP_FILL,
  FRACTURE_CRACK_STROKE,
  TREATMENT_META,
} from "@/lib/fdi/tooth-visuals";
import type { CatalogItemSummary } from "@/app/actions/catalog";
import type { Currency, Procedure, ProcedureType, ToothCondition, Visit } from "@/lib/types";

/** Sentinel `<select>` value for "no catalog item, type it yourself" — kept
 * distinct from `""` so a never-selected default and a deliberate opt-out
 * of the catalog can't be confused. */
const CUSTOM_ENTRY_VALUE = "custom";

/** Standard dental planning rarely spans more than 5 visits — the Visit
 * dropdown offers this fixed range up front (rather than only whatever's
 * already in `state.visits`) so a procedure can jump straight to "Visit 3"
 * without the user first clicking "+ Add visit" three times. The store's
 * `updateProcedure` (lib/store/offer-store.ts) auto-creates any visit
 * number picked this way. */
const MAX_STANDARD_VISITS = 5;

/** One toggle tile's swatch + label. Reuses the chart's own colors so the sidebar
 * and the odontogram never disagree about what "Decayed" or "Crown" looks like. */
interface ToggleMeta {
  label: string;
  swatch: string;
  edge: string;
  dashed?: boolean;
}

/** Pre-Treatment tab's exact button set — findings only, never a billable procedure. */
const CONDITION_TOGGLES: { condition: ToothCondition; meta: ToggleMeta }[] = [
  { condition: "DECAYED", meta: { label: "Decayed (Caries)", swatch: DECAY_CORE_FILL, edge: DECAY_CORE_STROKE } },
  { condition: "FRACTURED", meta: { label: "Fractured", swatch: FRACTURE_CHIP_FILL, edge: FRACTURE_CRACK_STROKE } },
  { condition: "MISSING", meta: { label: "Missing", swatch: TREATMENT_META.missing.swatch, edge: TREATMENT_META.missing.edge, dashed: true } },
  { condition: "EXISTING_CROWN", meta: { label: "Existing Crown", swatch: TREATMENT_META.crown.swatch, edge: TREATMENT_META.crown.edge } },
  { condition: "EXISTING_IMPLANT", meta: { label: "Existing Implant", swatch: TREATMENT_META.implant.swatch, edge: TREATMENT_META.implant.edge } },
];

/** Treatment Plan tab's exact button set — billable procedures only, never a finding. */
const PROCEDURE_TOGGLES: { type: ProcedureType; meta: ToggleMeta }[] = [
  { type: "IMPLANT", meta: { label: "Implant", swatch: TREATMENT_META.implant.swatch, edge: TREATMENT_META.implant.edge } },
  { type: "CROWN", meta: { label: "Crown", swatch: TREATMENT_META.crown.swatch, edge: TREATMENT_META.crown.edge } },
  { type: "VENEER", meta: { label: "Veneer Laminate", swatch: TREATMENT_META.veneer.swatch, edge: TREATMENT_META.veneer.edge } },
  { type: "ROOT_CANAL", meta: { label: "Root Canal", swatch: TREATMENT_META.rootcanal.swatch, edge: TREATMENT_META.rootcanal.edge } },
  { type: "FILLING", meta: { label: "Filling / Bonding", swatch: TREATMENT_META.filling.swatch, edge: TREATMENT_META.filling.edge } },
];

const Swatch = ({ meta }: { meta: ToggleMeta }) => (
  <span
    className="h-3 w-3 flex-none rounded-[5px]"
    style={{ background: meta.swatch, border: `1.5px ${meta.dashed ? "dashed" : "solid"} ${meta.edge}` }}
  />
);

/** Identical styling to RealisticChart's own Pre-Treatment/Treatment Plan tabs. */
const tabClass = (active: boolean) =>
  `rounded-full px-5 py-2.5 text-[12.5px] font-bold tracking-[.06em] transition-all duration-150 ${
    active ? "bg-navy-800 text-white shadow-[0_6px_14px_-6px_rgba(11,31,58,.6)]" : "bg-transparent text-slate-500"
  }`;

/** Pre-Treatment tiles: teal-filled when active — a clinical finding, not a charge. */
const conditionToggleClass = (active: boolean) =>
  `flex items-center gap-2.5 rounded-[18px] border px-3 py-2.5 text-left text-[12px] font-bold leading-tight transition-all duration-150 ${
    active
      ? "border-[#2BB3C8] bg-[#2BB3C8] text-white shadow-[0_10px_20px_-10px_rgba(43,179,200,.65)]"
      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-[#2BB3C8]/50 hover:bg-white"
  }`;

/** Treatment Plan tiles: navy-filled the instant it's on the tooth. */
const procedureToggleClass = (active: boolean) =>
  `flex items-center gap-2.5 rounded-[18px] border px-3 py-2.5 text-left text-[12px] font-bold leading-tight transition-all duration-150 ${
    active
      ? "border-gold-400 bg-navy-800 text-white shadow-[0_10px_20px_-10px_rgba(11,31,58,.65)]"
      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-navy-800/25 hover:bg-white"
  }`;

/** Compact inline inputs for the applied-procedures list — sized to sit in a
 * single row next to the label and Remove link, not the full-width form field. */
const INLINE_NUMBER_INPUT =
  "rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs font-semibold text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";
const INLINE_SELECT_INPUT = `${INLINE_NUMBER_INPUT} pr-1`;

/**
 * Renders ONLY findings. This component never receives `procedures` as a prop —
 * it is structurally incapable of rendering a billable procedure, by construction,
 * not just by a conditional. That's the fix for the two tabs bleeding into each other.
 */
function PreTreatmentPanel({
  conditions,
  onToggle,
}: {
  conditions: ToothCondition[];
  onToggle: (condition: ToothCondition) => void;
}) {
  return (
    <div>
      <span className={FIELD_LABEL}>Current Condition</span>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {CONDITION_TOGGLES.map(({ condition, meta }) => (
          <button
            key={condition}
            type="button"
            onClick={() => onToggle(condition)}
            className={conditionToggleClass(conditions.includes(condition))}
          >
            <Swatch meta={meta} />
            {meta.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[11px] font-medium text-slate-400 [text-wrap:pretty]">
        Findings can combine — a tooth can be both Decayed and Fractured at once.
      </p>
    </div>
  );
}

/**
 * Renders ONLY billable procedures. This component never receives `conditions`
 * as a prop — it cannot render "Decayed" or "Fractured" even by accident.
 *
 * Instant Charting: a toggle tile adds a procedure at default values (£0,
 * qty 1, first visit) the instant it's clicked — no draft step — so the
 * tooth's SVG graphic updates immediately. Pricing then happens inline, in
 * the applied-procedures list below, via `onUpdate`.
 */
function TreatmentPlanPanel({
  procedures,
  visits,
  currency,
  catalogItems,
  onAdd,
  onRemove,
  onUpdate,
}: {
  procedures: Procedure[];
  visits: Visit[];
  currency: Currency;
  catalogItems: CatalogItemSummary[];
  onAdd: (procedure: Omit<Procedure, "id">) => void;
  onRemove: (procedureId: string) => void;
  onUpdate: (procedureId: string, updates: Partial<Omit<Procedure, "id">>) => void;
}) {
  const countFor = (type: ProcedureType) => procedures.filter((p) => p.procedureType === type).length;

  // Union of the standard 1-5 range with whatever already exists, so a plan
  // that previously grew past 5 visits (via repeated "+ Add visit" clicks)
  // still shows every one of them here instead of silently hiding a select
  // option for a visit a procedure is already assigned to.
  const visitNumberOptions = Array.from(
    new Set([...Array.from({ length: MAX_STANDARD_VISITS }, (_, i) => i + 1), ...visits.map((v) => v.visitNumber)]),
  ).sort((a, b) => a - b);

  const toggleProcedure = (type: ProcedureType) => {
    const existing = procedures.filter((p) => p.procedureType === type);
    if (existing.length > 0) {
      existing.forEach((p) => onRemove(p.id));
      return;
    }
    onAdd({ procedureType: type, unitPriceMinor: 0, quantity: 1, visitNumber: visits[0]?.visitNumber ?? 1 });
  };

  return (
    <div>
      <span className={FIELD_LABEL}>Planned Treatment</span>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {PROCEDURE_TOGGLES.map(({ type, meta }) => {
          const count = countFor(type);
          return (
            <button
              key={type}
              type="button"
              onClick={() => toggleProcedure(type)}
              className={procedureToggleClass(count > 0)}
            >
              <Swatch meta={meta} />
              {meta.label}
              {count > 0 ? <span className="ml-auto text-[10px] font-bold tabular-nums opacity-70">{count}</span> : null}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] font-medium text-slate-400 [text-wrap:pretty]">
        Click a treatment to add it instantly — it appears on the tooth right away. Set its price, quantity and visit below.
      </p>

      {procedures.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {procedures.map((proc) => (
            <li
              key={proc.id}
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl border border-slate-200 bg-navy-50 px-3 py-2 text-xs"
            >
              <span className="flex-1 basis-full font-semibold text-navy-800 sm:basis-auto">
                {PROCEDURE_LABELS[proc.procedureType]}
              </span>

              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Select Treatment Catalog
                <select
                  value={proc.catalogItemId ?? CUSTOM_ENTRY_VALUE}
                  onChange={(e) => {
                    const selectedId = e.target.value;
                    if (selectedId === CUSTOM_ENTRY_VALUE) {
                      onUpdate(proc.id, { catalogItemId: undefined });
                      return;
                    }
                    const item = catalogItems.find((c) => c.id === selectedId);
                    if (!item) return;
                    onUpdate(proc.id, {
                      catalogItemId: item.id,
                      description: item.name,
                      unitPriceMinor: item.priceMinor,
                    });
                  }}
                  className={`max-w-[10rem] ${INLINE_SELECT_INPUT}`}
                >
                  <option value={CUSTOM_ENTRY_VALUE}>Custom / Manual Entry</option>
                  {catalogItems
                    .filter((item) => item.visualType === PROCEDURE_TYPE_TO_VISUAL_TYPE[proc.procedureType])
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} — {formatMinor(item.priceMinor, currency)}
                      </option>
                    ))}
                </select>
              </span>

              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Price
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={proc.unitPriceMinor / 100}
                  onChange={(e) =>
                    onUpdate(proc.id, { unitPriceMinor: Math.round(Math.max(0, e.target.valueAsNumber || 0) * 100) })
                  }
                  className={`w-16 ${INLINE_NUMBER_INPUT}`}
                />
              </span>

              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Qty
                <input
                  type="number"
                  min={1}
                  value={proc.quantity}
                  onChange={(e) => onUpdate(proc.id, { quantity: Math.max(1, Math.round(e.target.valueAsNumber || 1)) })}
                  className={`w-12 ${INLINE_NUMBER_INPUT}`}
                />
              </span>

              <select
                value={proc.visitNumber}
                onChange={(e) => onUpdate(proc.id, { visitNumber: Number(e.target.value) })}
                className={`max-w-[6.5rem] ${INLINE_SELECT_INPUT}`}
              >
                {visitNumberOptions.map((n) => (
                  <option key={n} value={n}>
                    Visit {n}
                  </option>
                ))}
              </select>

              <span className="ml-auto font-semibold text-navy-800">
                {formatMinor(proc.unitPriceMinor * proc.quantity, currency)}
              </span>
              <button type="button" onClick={() => onRemove(proc.id)} className="font-medium text-red-600 hover:underline">
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface ToothEditorProps {
  fdiNumber: number;
}

export function ToothEditor({ fdiNumber }: ToothEditorProps) {
  const tooth = useOfferStore((s) => s.teeth[fdiNumber]);
  const toggleToothCondition = useOfferStore((s) => s.toggleToothCondition);
  const resetTooth = useOfferStore((s) => s.resetTooth);
  const addProcedure = useOfferStore((s) => s.addProcedure);
  const removeProcedure = useOfferStore((s) => s.removeProcedure);
  const updateProcedure = useOfferStore((s) => s.updateProcedure);
  const visits = useOfferStore((s) => s.visits);
  const currency = useOfferStore((s) => s.currency);
  const catalogItems = useOfferStore((s) => s.catalogItems);
  // Shared with the main chart via the store, so both panels' Pre-Treatment/
  // Treatment Plan tabs always stay in lockstep.
  const tab = useOfferStore((s) => s.chartView);
  const setTab = useOfferStore((s) => s.setChartView);

  if (!tooth) {
    return (
      <p className="text-sm text-zinc-500">
        Tooth {fdiNumber} is not on the plan yet — click it on the chart to add it.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <h3 className="text-sm font-bold text-navy-800">Tooth {fdiNumber}</h3>

      <div className="flex w-max gap-1 rounded-full border border-slate-200 bg-[#F1F5FA] p-1">
        <button type="button" onClick={() => setTab("pre")} className={tabClass(tab === "pre")}>
          Pre-Treatment
        </button>
        <button type="button" onClick={() => setTab("plan")} className={tabClass(tab === "plan")}>
          Treatment Plan
        </button>
      </div>

      {tab === "pre" ? (
        <PreTreatmentPanel
          conditions={tooth.conditions}
          onToggle={(condition) => toggleToothCondition(fdiNumber, condition)}
        />
      ) : (
        <TreatmentPlanPanel
          procedures={tooth.procedures}
          visits={visits}
          currency={currency}
          catalogItems={catalogItems}
          onAdd={(procedure) => addProcedure(fdiNumber, procedure)}
          onRemove={(procedureId) => removeProcedure(fdiNumber, procedureId)}
          onUpdate={(procedureId, updates) => updateProcedure(fdiNumber, procedureId, updates)}
        />
      )}

      <button
        type="button"
        onClick={() => resetTooth(fdiNumber)}
        className="flex w-full items-center justify-center gap-2 rounded-full border border-dashed border-slate-300 py-2.5 text-[11px] font-bold uppercase tracking-[.14em] text-slate-400 transition hover:border-red-300 hover:text-red-500"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 6h18" />
          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
        </svg>
        Clear tooth
      </button>
    </div>
  );
}
