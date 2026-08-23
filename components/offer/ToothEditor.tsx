"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  procedureFormSchema,
  type ProcedureFormInput,
  type ProcedureFormValues,
} from "@/lib/validation/patient-schema";
import { useOfferStore } from "@/lib/store/offer-store";
import { formatMinor } from "@/lib/pricing";
import type { ToothCondition } from "@/lib/types";

const CONDITIONS: ToothCondition[] = [
  "HEALTHY",
  "DECAYED",
  "MISSING",
  "FRACTURED",
  "IMPACTED",
  "EXISTING_IMPLANT",
  "EXISTING_CROWN",
  "EXISTING_BRIDGE",
  "ROOT_CANAL_TREATED",
  "PERIODONTAL_DISEASE",
];

const PROCEDURE_TYPES: ProcedureFormValues["procedureType"][] = [
  "FILLING",
  "CROWN",
  "BRIDGE",
  "VENEER",
  "IMPLANT",
  "ABUTMENT",
  "ROOT_CANAL",
  "EXTRACTION",
  "BONE_GRAFT",
  "SCALE_AND_POLISH",
  "WHITENING",
  "ORTHODONTIC_ALIGNER",
];

interface ToothEditorProps {
  fdiNumber: number;
}

export function ToothEditor({ fdiNumber }: ToothEditorProps) {
  const tooth = useOfferStore((s) => s.teeth[fdiNumber]);
  const setToothCondition = useOfferStore((s) => s.setToothCondition);
  const removeTooth = useOfferStore((s) => s.removeTooth);
  const addProcedure = useOfferStore((s) => s.addProcedure);
  const removeProcedure = useOfferStore((s) => s.removeProcedure);
  const visits = useOfferStore((s) => s.visits);
  const currency = useOfferStore((s) => s.currency);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProcedureFormInput, unknown, ProcedureFormValues>({
    resolver: zodResolver(procedureFormSchema),
    defaultValues: {
      procedureType: "FILLING",
      quantity: 1,
      unitPrice: 0,
      visitNumber: visits[0]?.visitNumber ?? 1,
    },
  });

  if (!tooth) {
    return (
      <p className="text-sm text-zinc-500">
        Tooth {fdiNumber} is not on the plan yet — click it on the chart to add it.
      </p>
    );
  }

  const onSubmit = (values: ProcedureFormValues) => {
    addProcedure(fdiNumber, {
      procedureType: values.procedureType,
      description: values.description,
      unitPriceMinor: Math.round(values.unitPrice * 100),
      quantity: values.quantity,
      visitNumber: values.visitNumber,
    });
    reset({ ...values, description: "" });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Tooth {fdiNumber}</h3>
        <button
          type="button"
          onClick={() => removeTooth(fdiNumber)}
          className="text-xs text-red-600 hover:underline"
        >
          Remove tooth
        </button>
      </div>

      <div>
        <label className="block text-xs font-medium text-zinc-600">Condition</label>
        <select
          value={tooth.condition}
          onChange={(e) => setToothCondition(fdiNumber, e.target.value as ToothCondition)}
          className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
        >
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {c.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </div>

      <ul className="space-y-1">
        {tooth.procedures.map((proc) => (
          <li
            key={proc.id}
            className="flex items-center justify-between rounded bg-zinc-50 px-2 py-1 text-xs"
          >
            <span>
              Visit {proc.visitNumber} · {proc.procedureType.replaceAll("_", " ")} × {proc.quantity} —{" "}
              {formatMinor(proc.unitPriceMinor * proc.quantity, currency)}
            </span>
            <button
              type="button"
              onClick={() => removeProcedure(fdiNumber, proc.id)}
              className="text-red-600 hover:underline"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-2 gap-2 border-t border-zinc-200 pt-3">
        <div className="col-span-2">
          <label className="block text-xs font-medium text-zinc-600">Procedure</label>
          <select
            {...register("procedureType")}
            className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            {PROCEDURE_TYPES.map((p) => (
              <option key={p} value={p}>
                {p.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-600">Unit price</label>
          <input
            type="number"
            step="0.01"
            {...register("unitPrice")}
            className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
          {errors.unitPrice ? (
            <p className="mt-1 text-xs text-red-600">{errors.unitPrice.message}</p>
          ) : null}
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-600">Quantity</label>
          <input
            type="number"
            {...register("quantity")}
            className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
          {errors.quantity ? (
            <p className="mt-1 text-xs text-red-600">{errors.quantity.message}</p>
          ) : null}
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-600">Visit</label>
          <select
            {...register("visitNumber")}
            className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            {visits.map((v) => (
              <option key={v.visitNumber} value={v.visitNumber}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 flex items-end">
          <button
            type="submit"
            className="w-full rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            Add procedure
          </button>
        </div>
      </form>
    </div>
  );
}
