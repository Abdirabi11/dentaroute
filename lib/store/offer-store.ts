import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";
import { isValidFdiNumber } from "@/lib/fdi/constants";
import { calculatePricing } from "@/lib/pricing";
import { mapTreatmentPlanToOfferData } from "@/lib/treatment-plan-mapping";
import { DEFAULT_PDF_LOCALE, type PdfLocale } from "@/lib/pdf/resolve-locale";
import type { TreatmentPlanDetail } from "@/app/actions/treatments";
import type { CatalogItemSummary } from "@/app/actions/catalog";
import type {
  Currency,
  PatientDetails,
  PatientMediaItem,
  PlanTooth,
  Procedure,
  PricingBreakdown,
  ProcedureType,
  ToothCondition,
  Visit,
} from "@/lib/types";

interface OfferState {
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: Record<number, PlanTooth>;
  media: PatientMediaItem[];
  /** Procedure catalog, fetched once via `getCatalogItems()` when
   * `OfferBuilder` mounts (both the new-offer and resume-editing flows
   * render it) and powers the "Select Treatment Catalog" dropdown in
   * `ToothEditor.tsx`. Reference data, not part of the offer being edited —
   * excluded from `persist`'s `partialize` below, same reasoning as `media`. */
  catalogItems: CatalogItemSummary[];
  /** Shared by the main chart and the Tooth Editor sidebar, so their
   * Pre-Treatment/Treatment Plan tabs always stay in lockstep. */
  chartView: "pre" | "plan";
  /** Role label shown next to the preparing clinician on the offer's cover
   * page — e.g. "Dr. A. Whitfield, DDS · Medical Coordinator". Editable from
   * Settings so a clinic can title the role however it prefers. */
  agentName: string;
  /** The treating clinician's name, shown alongside `agentName` on the
   * offer's cover page — e.g. "Prepared by {agentName} for Dr. {doctorName}".
   * Empty by default; the cover page degrades gracefully when unset. */
  doctorName: string;
  /** The PDF's language — chosen per offer, for the *patient* reading it,
   * completely independent of the agent's own UI language. Defaults to the
   * agent's current UI locale the first time `PdfLanguagePicker` mounts
   * (components/offer/PdfLanguagePicker.tsx seeds it via `useLocale()`),
   * but from then on is a plain, overridable, persisted field like any
   * other offer detail — not re-derived from the UI on every render, so an
   * agent's choice sticks even if their own interface language changes
   * mid-edit. */
  pdfLocale: PdfLocale;
  /** Selected Doctor/Hospital/BankAccount definitions for this offer — plain
   * ids, mirroring `stageId`/`teamId`'s convention elsewhere in the CRM.
   * `null` means "none selected"; the PDF falls back to `doctorName`/no
   * hospital block/no bank block when unset. Persisted like any other
   * offer field (not excluded in `partialize` below). */
  doctorId: string | null;
  hospitalId: string | null;
  bankAccountId: string | null;
  /** CRM bridge (Phase 1 finale): `CatalogItem` ids drawn from a Lead's
   * assigned services, seeded once by `CreateOfferPageClient.tsx` when
   * `/create` is visited with a `?leadId=`. Informational only — a
   * `Procedure` always belongs to a specific charted tooth (see
   * `PlanTooth.procedures`, lib/types.ts), and a Lead's service has no
   * tooth to attach to, so this can't auto-add real procedures. Surfaced by
   * `RecommendedServices.tsx` as a reference panel the agent charts
   * against manually. */
  recommendedCatalogItemIds: string[];

  setPatient: (patient: Partial<PatientDetails>) => void;
  setCurrency: (currency: Currency) => void;
  setHeadlineDiscountPercent: (percent: number) => void;

  addVisit: (label: string) => number;
  removeVisit: (visitNumber: number) => void;

  /** Toggles a tooth's presence on the chart with a starting set of conditions. */
  toggleTooth: (fdiNumber: number, conditions?: ToothCondition[]) => void;
  /** Toggles one finding's membership in the tooth's `conditions` array — a tooth
   * can carry several at once. Selecting MISSING clears every other finding;
   * selecting anything else while MISSING is set drops MISSING. */
  toggleToothCondition: (fdiNumber: number, condition: ToothCondition) => void;
  removeTooth: (fdiNumber: number) => void;
  /** "Clear tooth": resets conditions back to HEALTHY and drops every procedure,
   * without removing the tooth itself from the plan. */
  resetTooth: (fdiNumber: number) => void;

  addProcedure: (
    fdiNumber: number,
    procedure: Omit<Procedure, "id">,
  ) => void;
  removeProcedure: (fdiNumber: number, procedureId: string) => void;
  /** Inline pricing edit — Price/Qty/Visit inputs in the Tooth Editor's
   * applied-procedures list call this directly, no draft/staging step. */
  updateProcedure: (
    fdiNumber: number,
    procedureId: string,
    updates: Partial<Omit<Procedure, "id">>,
  ) => void;

  addMedia: (item: Omit<PatientMediaItem, "id">) => void;
  removeMedia: (id: string) => void;

  setCatalogItems: (items: CatalogItemSummary[]) => void;

  setChartView: (view: "pre" | "plan") => void;
  setAgentName: (name: string) => void;
  setDoctorName: (name: string) => void;
  setPdfLocale: (locale: PdfLocale) => void;
  setDoctorId: (id: string | null) => void;
  setHospitalId: (id: string | null) => void;
  setBankAccountId: (id: string | null) => void;
  setRecommendedCatalogItemIds: (ids: string[]) => void;

  /** Hydrates `patient`/`currency`/`headlineDiscountPercent`/`visits`/`teeth`
   * from a saved plan fetched via `getTreatmentPlanById` — resume-editing.
   * `media` is cleared too: it isn't persisted at all, so leaving whatever
   * was in the store would show a previous plan's images against this one. */
  loadTreatmentPlan: (plan: NonNullable<TreatmentPlanDetail>) => void;

  reset: () => void;
  getPricing: () => PricingBreakdown;
}

const initialState = {
  // `caseId` must be a static, deterministic value here — this object seeds
  // both the server/static-prerendered HTML and the client's first render,
  // and React hydration requires those two to match exactly. A random id
  // generated at module load would differ between the build-time value
  // baked into the static `/create` page and whatever the client computed,
  // producing a hydration mismatch. The real id is generated strictly
  // client-side, post-hydration, by a `useEffect` in
  // app/(protected)/create/page.tsx.
  patient: { firstName: "", lastName: "", email: "", phone: "", caseId: "" } as PatientDetails,
  currency: "GBP" as Currency,
  headlineDiscountPercent: 0,
  visits: [{ visitNumber: 1, label: "Visit 1" }] as Visit[],
  teeth: {} as Record<number, PlanTooth>,
  media: [] as PatientMediaItem[],
  catalogItems: [] as CatalogItemSummary[],
  chartView: "pre" as "pre" | "plan",
  agentName: "Medical Coordinator",
  doctorName: "",
  // `PdfLanguagePicker` overwrites this to the agent's own UI locale the
  // instant it mounts (a real per-offer choice needs a real default, not
  // an arbitrary hardcoded one) — this static "en" only matters for the
  // brief window before that first client-side effect runs, and for SSR.
  pdfLocale: DEFAULT_PDF_LOCALE,
  doctorId: null as string | null,
  hospitalId: null as string | null,
  bankAccountId: null as string | null,
  recommendedCatalogItemIds: [] as string[],
};

function generateProcedureId(): string {
  return `proc_${Math.random().toString(36).slice(2, 11)}`;
}

function generateMediaId(): string {
  return `media_${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * `persist`'s wrapped `set()` writes to storage on *every* state change —
 * including the synchronous `reset()`/`loadTreatmentPlan()` calls that
 * `app/(protected)/create/page.tsx` and `ResumeOfferLoader.tsx` deliberately
 * make in their render bodies (so a descendant never mounts against stale
 * store state — see those files' own comments). Those calls also run during
 * SSR, where `localStorage` doesn't exist — the default `createJSONStorage
 * (() => localStorage)` would reference it unconditionally and throw, which
 * `persist` swallows into exactly the console warning reported here:
 * "[zustand persist middleware] Unable to update item 'dental-offer-store'".
 * Falling back to an inert no-op storage on the server removes that warning
 * at its source instead of just living with it.
 */
const ssrSafeStorage = createJSONStorage(() => {
  if (typeof window === "undefined") {
    return {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
  }
  return localStorage;
});

export const useOfferStore = create<OfferState>()(
  persist(
    immer((set, get) => ({
      ...initialState,

      setPatient: (patient) =>
        set((state) => {
          Object.assign(state.patient, patient);
        }),

      setCurrency: (currency) =>
        set((state) => {
          state.currency = currency;
        }),

      setHeadlineDiscountPercent: (percent) =>
        set((state) => {
          state.headlineDiscountPercent = Math.min(100, Math.max(0, percent));
        }),

      addVisit: (label) => {
        const nextVisitNumber = Math.max(0, ...get().visits.map((v) => v.visitNumber)) + 1;
        set((state) => {
          state.visits.push({ visitNumber: nextVisitNumber, label });
        });
        return nextVisitNumber;
      },

      removeVisit: (visitNumber) =>
        set((state) => {
          state.visits = state.visits.filter((v) => v.visitNumber !== visitNumber);
          for (const tooth of Object.values(state.teeth)) {
            tooth.procedures = tooth.procedures.filter((p) => p.visitNumber !== visitNumber);
          }
        }),

      toggleTooth: (fdiNumber, conditions = ["HEALTHY"]) => {
        if (!isValidFdiNumber(fdiNumber)) {
          throw new Error(`Invalid FDI tooth number: ${fdiNumber}`);
        }
        set((state) => {
          if (state.teeth[fdiNumber]) {
            delete state.teeth[fdiNumber];
          } else {
            state.teeth[fdiNumber] = { fdiNumber, conditions, procedures: [] };
          }
        });
      },

      toggleToothCondition: (fdiNumber, condition) => {
        if (!isValidFdiNumber(fdiNumber)) {
          throw new Error(`Invalid FDI tooth number: ${fdiNumber}`);
        }
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (!tooth) {
            state.teeth[fdiNumber] = { fdiNumber, conditions: [condition], procedures: [] };
            return;
          }

          if (tooth.conditions.includes(condition)) {
            tooth.conditions = tooth.conditions.filter((c) => c !== condition);
            if (tooth.conditions.length === 0) tooth.conditions = ["HEALTHY"];
            return;
          }

          tooth.conditions =
            condition === "MISSING"
              ? ["MISSING"]
              : [...tooth.conditions.filter((c) => c !== "MISSING" && c !== "HEALTHY"), condition];
        });
      },

      removeTooth: (fdiNumber) =>
        set((state) => {
          delete state.teeth[fdiNumber];
        }),

      resetTooth: (fdiNumber) =>
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (!tooth) return;
          tooth.conditions = ["HEALTHY"];
          tooth.procedures = [];
        }),

      addProcedure: (fdiNumber, procedure) =>
        set((state) => {
          // A procedure can be charted before any condition/toggle has ever
          // registered the tooth in `state.teeth` (e.g. a fresh "healthy"
          // tooth) — treat that as implicitly HEALTHY rather than throwing,
          // mirroring `toggleToothCondition`'s own untracked-tooth handling.
          if (!state.teeth[fdiNumber]) {
            state.teeth[fdiNumber] = { fdiNumber, conditions: ["HEALTHY"], procedures: [] };
          }
          state.teeth[fdiNumber].procedures.push({ ...procedure, id: generateProcedureId() });
        }),

      removeProcedure: (fdiNumber, procedureId) =>
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (!tooth) return;
          tooth.procedures = tooth.procedures.filter((p) => p.id !== procedureId);
        }),

      updateProcedure: (fdiNumber, procedureId, updates) =>
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (!tooth) return;
          const procedure = tooth.procedures.find((p) => p.id === procedureId);
          if (!procedure) return;

          // The Visit dropdown (components/offer/ToothEditor.tsx) offers a
          // fixed Visit 1-5 range regardless of which visits already exist,
          // so a procedure can be reassigned to a visit number nothing has
          // created yet. Without this, "Treatment Schedule" (which only
          // renders a `<VisitPricingTable>` per entry in `state.visits`)
          // would have nowhere to show it — the procedure silently
          // disappears until the user manually clicks "+ Add visit". Filling
          // every gap up to the target number (not just the target itself)
          // means jumping straight to Visit 3 doesn't leave Visit 2 missing.
          if (updates.visitNumber !== undefined) {
            const existingNumbers = new Set(state.visits.map((v) => v.visitNumber));
            for (let n = 1; n <= updates.visitNumber; n++) {
              if (!existingNumbers.has(n)) {
                state.visits.push({ visitNumber: n, label: `Visit ${n}` });
                existingNumbers.add(n);
              }
            }
            state.visits.sort((a, b) => a.visitNumber - b.visitNumber);
          }

          Object.assign(procedure, updates);
        }),

      addMedia: (item) =>
        set((state) => {
          state.media.push({ ...item, id: generateMediaId() });
        }),

      removeMedia: (id) =>
        set((state) => {
          state.media = state.media.filter((m) => m.id !== id);
        }),

      setCatalogItems: (items) =>
        set((state) => {
          state.catalogItems = items;
        }),

      setChartView: (view) =>
        set((state) => {
          state.chartView = view;
        }),

      setAgentName: (name) =>
        set((state) => {
          state.agentName = name;
        }),

      setDoctorName: (name) =>
        set((state) => {
          state.doctorName = name;
        }),

      setPdfLocale: (locale) =>
        set((state) => {
          state.pdfLocale = locale;
        }),

      setDoctorId: (id) =>
        set((state) => {
          state.doctorId = id;
        }),

      setHospitalId: (id) =>
        set((state) => {
          state.hospitalId = id;
        }),

      setBankAccountId: (id) =>
        set((state) => {
          state.bankAccountId = id;
        }),

      setRecommendedCatalogItemIds: (ids) =>
        set((state) => {
          state.recommendedCatalogItemIds = ids;
        }),

      loadTreatmentPlan: (plan) =>
        set((state) => {
          const data = mapTreatmentPlanToOfferData(plan);
          state.patient = data.patient;
          state.currency = data.currency;
          state.headlineDiscountPercent = data.headlineDiscountPercent;
          state.visits = data.visits;
          state.teeth = Object.fromEntries(data.teeth.map((tooth) => [tooth.fdiNumber, tooth]));
          state.media = [];
          state.pdfLocale = data.pdfLocale;
          state.doctorId = data.doctorId;
          state.hospitalId = data.hospitalId;
          state.bankAccountId = data.bankAccountId;
          // A saved `TreatmentPlan` carries no Lead reference at all (only
          // `Patient` <-> `TreatmentPlan` is a real relation) — any
          // recommendation left over from an earlier `/create?leadId=`
          // session on this same browser is unrelated to whatever plan is
          // being resumed here, so it's cleared rather than carried over.
          state.recommendedCatalogItemIds = [];
        }),

      reset: () =>
        set(() => ({
          ...initialState,
          // `caseId` stays `""` here too — see the hydration note on
          // `initialState.patient` above. `reset()` runs synchronously
          // during `/create`'s first render (deliberately, per that page's
          // own comment), which is exactly the render React hydration
          // diffs against the static HTML, so it can't introduce a random
          // value either without hitting the same mismatch.
          patient: { ...initialState.patient },
          visits: [...initialState.visits],
          teeth: {},
          media: [],
        })),

      getPricing: () => {
        const state = get();
        return calculatePricing({
          teeth: Object.values(state.teeth),
          currency: state.currency,
          headlineDiscountPercent: state.headlineDiscountPercent,
        });
      },
    })),
    {
      name: "dental-offer-store",
      storage: ssrSafeStorage,
      // Both routes that render `OfferBuilder` (`/create` via `reset()`,
      // `/create/[id]` via `ResumeOfferLoader`'s `loadTreatmentPlan()`)
      // already overwrite every persisted field synchronously, in the
      // render body, before any descendant mounts — that's a deliberate,
      // authoritative source of truth per those files' own comments, not a
      // fallback. `persist`'s *own* automatic rehydration-from-storage,
      // left at its default, runs asynchronously on the client shortly
      // after the store module loads and is not ordered relative to that
      // render-body call — when it lost the race and landed *after*
      // `loadTreatmentPlan()`, it silently overwrote the just-loaded
      // `patient` (and every other persisted field) with whatever an
      // earlier session/plan had left in `localStorage`, which is exactly
      // the "patient details wiped after refreshing /create/[id]" bug.
      // `skipHydration` turns off that automatic read entirely; since
      // nothing here ever depends on it (both routes always set correct
      // state themselves), this closes the race without losing anything.
      skipHydration: true,
      // Bumped when `PlanTooth.condition` (singular) became `conditions`
      // (array) — `migrate` upgrades anything persisted under the old shape
      // instead of leaving `conditions` undefined and crashing on read.
      version: 1,
      migrate: (persisted, version) => {
        const state = persisted as { teeth?: Record<string, { condition?: ToothCondition; conditions?: ToothCondition[] }> };
        if (version < 1 && state?.teeth) {
          for (const tooth of Object.values(state.teeth)) {
            if (!tooth.conditions) tooth.conditions = [tooth.condition ?? "HEALTHY"];
            delete tooth.condition;
          }
        }
        return state as OfferState;
      },
      // Uploaded images are base64 data URIs and can easily be several MB
      // each — persisting them would risk blowing localStorage's ~5MB quota
      // and stalling every store write on JSON-stringifying image bytes.
      // Media stays in-memory for the session; everything else still
      // survives a refresh.
      partialize: (state) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { media, catalogItems, ...persisted } = state;
        return persisted;
      },
    },
  ),
);

/**
 * Reactive pricing derived from store state. `getPricing()` on the store
 * itself is an imperative snapshot (safe for one-off reads, e.g. at PDF
 * export time) — it must not be used inside a `useOfferStore` selector,
 * since it allocates a new object every call and would loop
 * `useSyncExternalStore`.
 */
export function usePricing(): PricingBreakdown {
  const teeth = useOfferStore((s) => s.teeth);
  const currency = useOfferStore((s) => s.currency);
  const headlineDiscountPercent = useOfferStore((s) => s.headlineDiscountPercent);

  return useMemo(
    () => calculatePricing({ teeth: Object.values(teeth), currency, headlineDiscountPercent }),
    [teeth, currency, headlineDiscountPercent],
  );
}

export type { ProcedureType };
