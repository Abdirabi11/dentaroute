"use client";

import { useMemo } from "react";
import { useOfferStore } from "@/lib/store/offer-store";
import { UPPER_ROW, LOWER_ROW } from "@/lib/fdi/constants";
import {
  ABUTMENT_PATH,
  DECAY_CORE_PATH,
  DECAY_HALO_PATH,
  FRACTURE_CHIP_PATH,
  FRACTURE_CRACK_PATH,
  GHOST_PATH,
  IMPLANT_THREADS,
  SCREW_PATH,
  TOOTH_VIEWBOX,
  getToothTransform,
  shapeFor,
} from "@/lib/fdi/geometry";
import {
  DECAY_CORE_FILL,
  DECAY_CORE_STROKE,
  DECAY_HALO_FILL,
  FRACTURE_CHIP_FILL,
  FRACTURE_CHIP_STROKE,
  FRACTURE_CRACK_STROKE,
  ROOT_FILL,
  ROOT_LINE,
  TREATMENT_META,
  availableKeys,
  computeToothVisual,
  conditionsFlags,
  fullFlags,
  treatmentPlanPanelFlags,
  type ToothFlags,
  type TreatmentKey,
} from "@/lib/fdi/tooth-visuals";
import type { ProcedureType, ToothCondition } from "@/lib/types";

/**
 * Maps a chart treatment pill to the store mutation it drives. "missing" and
 * the pre-treatment pills (implant/crown/rootcanal/decayed/fractured) toggle
 * membership in the tooth's `conditions` array — a tooth can carry several
 * findings at once. The treatment-plan pills instantly add or remove a
 * billable `procedure` at default values (£0, qty 1, first visit) — Instant
 * Charting — priced afterwards inline in the Tooth Editor's procedures list.
 */
const CONDITION_FOR_KEY: Partial<Record<TreatmentKey, ToothCondition>> = {
  implant: "EXISTING_IMPLANT",
  crown: "EXISTING_CROWN",
  rootcanal: "ROOT_CANAL_TREATED",
  decayed: "DECAYED",
  fractured: "FRACTURED",
};

const PROCEDURE_FOR_KEY: Partial<Record<TreatmentKey, ProcedureType>> = {
  implant: "IMPLANT",
  crown: "CROWN",
  veneer: "VENEER",
  rootcanal: "ROOT_CANAL",
  filling: "FILLING",
};

const ALL_KEYS: TreatmentKey[] = ["missing", "implant", "crown", "veneer", "rootcanal", "filling", "decayed", "fractured"];

const tabClass = (active: boolean) =>
  `rounded-full px-5 py-2.5 text-[12.5px] font-bold tracking-[.06em] transition-all duration-150 ${
    active ? "bg-navy-800 text-white shadow-[0_6px_14px_-6px_rgba(11,31,58,.6)]" : "bg-transparent text-slate-500"
  }`;

const pillClass = (on: boolean) =>
  `inline-flex items-center gap-2.5 rounded-full border px-3.5 py-2 text-[12.5px] font-bold transition-all duration-150 ${
    on
      ? "border-navy-800 bg-navy-800 text-white shadow-[0_6px_14px_-8px_rgba(11,31,58,.7)]"
      : "border-slate-200 bg-white text-slate-700"
  }`;

interface RealisticChartProps {
  selectedFdi: number;
  onSelectTooth: (fdi: number) => void;
}

export function RealisticChart({ selectedFdi, onSelectTooth }: RealisticChartProps) {
  const teeth = useOfferStore((s) => s.teeth);
  const visits = useOfferStore((s) => s.visits);
  const toggleToothCondition = useOfferStore((s) => s.toggleToothCondition);
  const resetTooth = useOfferStore((s) => s.resetTooth);
  const addProcedure = useOfferStore((s) => s.addProcedure);
  const removeProcedure = useOfferStore((s) => s.removeProcedure);
  // Shared with the Tooth Editor sidebar via the store, so both panels'
  // Pre-Treatment/Treatment Plan tabs always stay in lockstep.
  const view = useOfferStore((s) => s.chartView);
  const setView = useOfferStore((s) => s.setChartView);

  // Drives the tooth SVG graphic. Pre-Treatment draws the raw findings as
  // charted. Treatment Plan draws the combined existing + planned picture,
  // but forces `decayed`/`fractured` off — those are pure pathology findings,
  // never a restoration, so a fractured or decayed tooth must render as a
  // clean slate the moment you switch to Treatment Plan, ready to show
  // whatever restoration is planned for it.
  const flagsFor = (fdi: number): ToothFlags => {
    const tooth = teeth[fdi];
    if (view === "pre") return conditionsFlags(tooth?.conditions ?? []);
    return { ...fullFlags(tooth), decayed: false, fractured: false };
  };

  // Drives the pill row and "selected tooth" summary below the chart. Plan
  // view must read planned procedures only (see treatmentPlanPanelFlags) —
  // never the combined fullFlags — or an existing crown/implant/root-canal
  // condition from the Pre-Treatment tab would show as an active pill and a
  // summary line item on the Treatment Plan tab.
  const panelFlagsFor = (fdi: number): ToothFlags => {
    const tooth = teeth[fdi];
    return view === "pre" ? conditionsFlags(tooth?.conditions ?? []) : treatmentPlanPanelFlags(tooth);
  };

  const keys = availableKeys(view);

  const counts = useMemo(() => {
    const c: Record<TreatmentKey, number> = {
      missing: 0,
      implant: 0,
      crown: 0,
      veneer: 0,
      rootcanal: 0,
      filling: 0,
      decayed: 0,
      fractured: 0,
    };
    for (const fdi of [...UPPER_ROW, ...LOWER_ROW]) {
      const tooth = teeth[fdi];
      const flags = view === "pre" ? conditionsFlags(tooth?.conditions ?? []) : treatmentPlanPanelFlags(tooth);
      for (const key of ALL_KEYS) if (flags[key]) c[key]++;
    }
    return c;
  }, [teeth, view]);

  const selectedFlags = panelFlagsFor(selectedFdi);
  const selectedNames = keys.filter((k) => selectedFlags[k]).map((k) => TREATMENT_META[k].label);

  function toggleTreatment(key: TreatmentKey) {
    const tooth = teeth[selectedFdi];

    if (key === "missing") {
      toggleToothCondition(selectedFdi, "MISSING");
      return;
    }

    if (view === "pre") {
      const condition = CONDITION_FOR_KEY[key];
      if (!condition) return;
      toggleToothCondition(selectedFdi, condition);
      return;
    }

    // Instant Charting: a not-yet-planned procedure pill adds it immediately
    // at default values, so the tooth's SVG graphic updates right away;
    // pricing happens afterwards, inline, in the Tooth Editor's procedures
    // list. An already-planned pill removes every instance of that type.
    const procedureType = PROCEDURE_FOR_KEY[key];
    if (!procedureType) return;
    const existing = tooth?.procedures.filter((p) => p.procedureType === procedureType) ?? [];
    if (existing.length > 0) {
      existing.forEach((p) => removeProcedure(selectedFdi, p.id));
      return;
    }
    addProcedure(selectedFdi, {
      procedureType,
      unitPriceMinor: 0,
      quantity: 1,
      visitNumber: visits[0]?.visitNumber ?? 1,
    });
  }

  const clearTooth = () => {
    if (teeth[selectedFdi]) resetTooth(selectedFdi);
  };

  return (
    <section className="rounded-4xl bg-white p-6 shadow-card sm:p-11">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinical Assessment</span>
        <h2 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Dental Chart · FDI</h2>
        <p className="m-0 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">
          Charted on the clinical odontogram — multi-layered anatomical teeth with restorations,
          endodontics and implants, recorded per surface.
        </p>
      </div>

      {/* Referenced by every tooth's filling overlay via url(#tx-hatch) — a single
          shared def, same technique the reference design uses. */}
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <defs>
          <pattern id="tx-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="#3B82F6" strokeWidth="1.3" />
          </pattern>
        </defs>
      </svg>

      <div className="mb-4 flex w-max gap-1 rounded-full border border-slate-200 bg-[#F1F5FA] p-1">
        <button type="button" onClick={() => setView("pre")} className={tabClass(view === "pre")}>
          Pre-Treatment
        </button>
        <button type="button" onClick={() => setView("plan")} className={tabClass(view === "plan")}>
          Treatment Plan
        </button>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-[linear-gradient(180deg,#FBFCFE,#F5F8FC)] px-6 py-8">
        <ToothGrid
          row={UPPER_ROW}
          isUpper
          labelAbove
          flagsFor={flagsFor}
          selectedFdi={selectedFdi}
          onSelect={onSelectTooth}
        />

        <div className="my-2.5 flex items-center gap-3.5">
          <span className="h-px flex-1 bg-[#DFE7F1]" />
          <span className="text-[10px] font-bold uppercase tracking-[.22em] text-[#B0BECF]">Midline</span>
          <span className="h-px flex-1 bg-[#DFE7F1]" />
        </div>

        <ToothGrid
          row={LOWER_ROW}
          isUpper={false}
          labelAbove={false}
          flagsFor={flagsFor}
          selectedFdi={selectedFdi}
          onSelect={onSelectTooth}
        />
      </div>

      <div className="mt-5 flex flex-col gap-4 rounded-[20px] border border-slate-200 bg-[#F7F9FC] px-6 py-5">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="text-[15px] font-extrabold text-navy-800">Tooth {selectedFdi}</span>
          <span className="text-[13px] font-semibold text-slate-500">
            {selectedNames.length ? selectedNames.join(" · ") : "No treatment assigned"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {keys.map((key) => {
            const meta = TREATMENT_META[key];
            const on = selectedFlags[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggleTreatment(key)}
                className={pillClass(on)}
              >
                <span
                  className="h-3.5 w-3.5 flex-none rounded-[5px]"
                  style={{
                    background: meta.swatch,
                    border: `1.5px ${key === "missing" ? "dashed" : "solid"} ${meta.edge}`,
                  }}
                />
                {meta.label}
                <span className="text-[11px] font-bold tabular-nums opacity-55">{counts[key]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={clearTooth}
            className="rounded-full border-[1.5px] border-dashed border-[#C7D2E0] px-4 py-2 text-xs font-bold text-slate-500"
          >
            Clear tooth
          </button>
        </div>
        <span className="text-xs font-medium text-slate-400 [text-wrap:pretty]">
          {view === "pre"
            ? "Pre-treatment findings can combine — a tooth may carry several at once."
            : "Click a pill to add it instantly at the tooth panel's default price — set the real price there. Click it again to remove it."}
        </span>
      </div>
    </section>
  );
}

interface ToothGridProps {
  row: number[];
  isUpper: boolean;
  labelAbove: boolean;
  flagsFor: (fdi: number) => ToothFlags;
  selectedFdi: number;
  onSelect: (fdi: number) => void;
}

function ToothGrid({ row, isUpper, labelAbove, flagsFor, selectedFdi, onSelect }: ToothGridProps) {
  return (
    <div className="grid grid-cols-[repeat(16,1fr)] gap-[3px]">
      {row.map((fdi) => (
        <Tooth
          key={fdi}
          fdi={fdi}
          isUpper={isUpper}
          labelAbove={labelAbove}
          flags={flagsFor(fdi)}
          selected={selectedFdi === fdi}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

interface ToothProps {
  fdi: number;
  isUpper: boolean;
  labelAbove: boolean;
  flags: ToothFlags;
  selected: boolean;
  onSelect: (fdi: number) => void;
}

function Tooth({ fdi, isUpper, labelAbove, flags, selected, onSelect }: ToothProps) {
  const shape = shapeFor(fdi);
  const visual = computeToothVisual(fdi, flags);
  const transform = getToothTransform(isUpper);

  const label = (
    <span className="text-[10.5px] font-bold tabular-nums text-slate-400">{fdi}</span>
  );

  return (
    <div className="flex flex-col items-center gap-[7px]">
      {labelAbove ? label : null}
      <button
        type="button"
        onClick={() => onSelect(fdi)}
        title={visual.label}
        className="w-full border-0 bg-transparent p-0"
        style={{
          transition: "transform .16s ease",
          transform: selected ? "translateY(-3px)" : undefined,
        }}
      >
        <svg viewBox={TOOTH_VIEWBOX} width="100%" height="86" preserveAspectRatio="xMidYMid meet" style={{ display: "block", overflow: "visible" }}>
          {selected ? (
            <rect x={0.5} y={2} width={39} height={96} rx={12} fill="#FFF8EA" stroke="#C8A96A" strokeWidth={1.6} />
          ) : null}

          <g transform={transform}>
            {visual.showAnatomy ? (
              <g>
                {flags.implant ? (
                  <g>
                    <path d={SCREW_PATH} fill="#B0B8C1" stroke="#4A5568" strokeWidth={1} strokeLinejoin="round" />
                    {IMPLANT_THREADS.map((t, i) => (
                      <path key={`thread-${i}`} d={t.d} fill="none" stroke="#4A5568" strokeWidth={1.5} strokeLinecap="round" />
                    ))}
                    <path d={ABUTMENT_PATH} fill="#CBD5E1" stroke="#4A5568" strokeWidth={1} strokeLinejoin="round" />
                  </g>
                ) : (
                  shape.roots.map((d, i) => (
                    <path key={i} d={d} fill={ROOT_FILL} stroke={ROOT_LINE} strokeWidth={0.9} strokeLinejoin="round" />
                  ))
                )}

                <path
                  d={shape.crown}
                  fill={visual.crownFill}
                  stroke={visual.crownStroke}
                  strokeWidth={visual.crownStrokeWidth}
                  strokeLinejoin="round"
                />
                {flags.crown ? (
                  <ellipse cx={15} cy={68} rx={3.4} ry={7} fill="rgba(255,255,255,.85)" transform="rotate(-14 15 68)" />
                ) : null}

                {shape.canals.map((d, i) => (
                  <path key={i} d={d} fill="none" stroke={visual.canalStroke} strokeWidth={visual.canalStrokeWidth} strokeLinecap="round" />
                ))}

                {flags.decayed ? (
                  <g>
                    <path d={DECAY_HALO_PATH} fill={DECAY_HALO_FILL} />
                    <path d={DECAY_CORE_PATH} fill={DECAY_CORE_FILL} stroke={DECAY_CORE_STROKE} strokeWidth={0.6} strokeLinejoin="round" />
                  </g>
                ) : null}

                {flags.fractured ? (
                  <g>
                    <path d={FRACTURE_CHIP_PATH} fill={FRACTURE_CHIP_FILL} stroke={FRACTURE_CHIP_STROKE} strokeWidth={0.8} strokeLinejoin="round" />
                    <path d={FRACTURE_CRACK_PATH} fill="none" stroke={FRACTURE_CRACK_STROKE} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                ) : null}

                {flags.veneer ? (
                  <path d={shape.crown} fill="rgba(43,179,200,.17)" stroke="#2BB3C8" strokeWidth={2.1} strokeLinejoin="round" />
                ) : null}

                {flags.filling ? (
                  <g>
                    <path d={shape.crown} fill="url(#tx-hatch)" opacity={0.5} />
                    <circle cx={20} cy={76} r={4.2} fill="#3B82F6" stroke="#1D4ED8" strokeWidth={0.8} />
                  </g>
                ) : null}
              </g>
            ) : null}

            {flags.missing ? (
              <path d={GHOST_PATH} fill="none" stroke="#C2CEDD" strokeWidth={1.6} strokeDasharray="4 3" />
            ) : null}
          </g>
        </svg>
      </button>
      {labelAbove ? null : label}
    </div>
  );
}
