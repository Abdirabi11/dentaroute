import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";
import { isValidFdiNumber } from "@/lib/fdi/constants";
import { calculatePricing } from "@/lib/pricing";
import type {
  Currency,
  PatientDetails,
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

  setPatient: (patient: Partial<PatientDetails>) => void;
  setCurrency: (currency: Currency) => void;
  setHeadlineDiscountPercent: (percent: number) => void;

  addVisit: (label: string) => number;
  removeVisit: (visitNumber: number) => void;

  /** Toggles a tooth's presence on the chart with a starting condition. */
  toggleTooth: (fdiNumber: number, condition?: ToothCondition) => void;
  setToothCondition: (fdiNumber: number, condition: ToothCondition) => void;
  removeTooth: (fdiNumber: number) => void;

  addProcedure: (
    fdiNumber: number,
    procedure: Omit<Procedure, "id">,
  ) => void;
  removeProcedure: (fdiNumber: number, procedureId: string) => void;

  reset: () => void;
  getPricing: () => PricingBreakdown;
}

const initialState = {
  patient: { firstName: "", lastName: "", email: "", phone: "" } as PatientDetails,
  currency: "GBP" as Currency,
  headlineDiscountPercent: 0,
  visits: [{ visitNumber: 1, label: "Visit 1" }] as Visit[],
  teeth: {} as Record<number, PlanTooth>,
};

function generateProcedureId(): string {
  return `proc_${Math.random().toString(36).slice(2, 11)}`;
}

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

      toggleTooth: (fdiNumber, condition = "HEALTHY") => {
        if (!isValidFdiNumber(fdiNumber)) {
          throw new Error(`Invalid FDI tooth number: ${fdiNumber}`);
        }
        set((state) => {
          if (state.teeth[fdiNumber]) {
            delete state.teeth[fdiNumber];
          } else {
            state.teeth[fdiNumber] = { fdiNumber, condition, procedures: [] };
          }
        });
      },

      setToothCondition: (fdiNumber, condition) => {
        if (!isValidFdiNumber(fdiNumber)) {
          throw new Error(`Invalid FDI tooth number: ${fdiNumber}`);
        }
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (tooth) {
            tooth.condition = condition;
          } else {
            state.teeth[fdiNumber] = { fdiNumber, condition, procedures: [] };
          }
        });
      },

      removeTooth: (fdiNumber) =>
        set((state) => {
          delete state.teeth[fdiNumber];
        }),

      addProcedure: (fdiNumber, procedure) =>
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (!tooth) {
            throw new Error(`Cannot add a procedure to untracked tooth ${fdiNumber}`);
          }
          tooth.procedures.push({ ...procedure, id: generateProcedureId() });
        }),

      removeProcedure: (fdiNumber, procedureId) =>
        set((state) => {
          const tooth = state.teeth[fdiNumber];
          if (!tooth) return;
          tooth.procedures = tooth.procedures.filter((p) => p.id !== procedureId);
        }),

      reset: () =>
        set(() => ({
          ...initialState,
          patient: { ...initialState.patient },
          visits: [...initialState.visits],
          teeth: {},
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
    { name: "dental-offer-store" },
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
