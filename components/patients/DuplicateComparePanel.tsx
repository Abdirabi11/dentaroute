"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { dismissDuplicateCandidate, mergePatients, type DuplicateCandidateDto } from "@/app/actions/duplicates";
import type { PatientFieldChoices } from "@/lib/validation/merge-schema";

type FieldChoiceKey = keyof PatientFieldChoices;
type CompareFieldKey = "firstName" | "lastName" | "phoneE164" | "email" | "birthDate" | "passportNo";

type Side = "A" | "B";

/**
 * Task 3.2d, Step 2 — the compare panel. Field choices are collected as
 * "A" or "B" in local state (which patient's *value* wins), independent of
 * which side eventually becomes the actual survivor — that mapping only
 * happens at submit time (`toFieldChoices`), once the admin picks a
 * direction via one of the two merge buttons below.
 */
export function DuplicateComparePanel({ candidate }: { candidate: DuplicateCandidateDto }) {
  const router = useRouter();
  const format = useFormatter();
  const t = useTranslations("Patients");
  const [choices, setChoices] = useState<Partial<Record<FieldChoiceKey, Side>>>({});
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const { patientA, patientB } = candidate;

  // Reuses `Patients.detail.form.*` — the exact same field names already
  // translated on the Patient Record tab — via literal `t(...)` calls
  // (not a dynamic template on `CompareFieldKey`, to keep every key
  // checked against `messages/en.json` at compile time).
  const compareFields: { key: CompareFieldKey; label: string; fieldChoiceKey: FieldChoiceKey }[] = [
    { key: "firstName", label: t("detail.form.firstName"), fieldChoiceKey: "firstName" },
    { key: "lastName", label: t("detail.form.lastName"), fieldChoiceKey: "lastName" },
    { key: "phoneE164", label: t("detail.form.phone"), fieldChoiceKey: "phone" },
    { key: "email", label: t("detail.form.email"), fieldChoiceKey: "email" },
    { key: "birthDate", label: t("detail.form.birthDate"), fieldChoiceKey: "birthDate" },
    { key: "passportNo", label: t("detail.form.passportNo"), fieldChoiceKey: "passportNo" },
  ];

  const displayValue = (key: CompareFieldKey, value: string | null): string => {
    if (!value) return "—";
    if (key === "birthDate") return format.dateTime(new Date(value), { dateStyle: "medium" });
    return value;
  };

  const setChoice = (fieldChoiceKey: FieldChoiceKey, side: Side) => {
    setChoices((prev) => ({ ...prev, [fieldChoiceKey]: side }));
  };

  // A field the admin never touched is simply absent from `fieldChoices` —
  // `mergePatients` (lib/services/duplicates.ts) treats an omitted key as
  // "keep the survivor's own value", never as "keep patient A's/B's",
  // which is exactly right here since which side even *is* the survivor
  // isn't decided until the button below is clicked.
  const toFieldChoices = (survivorSide: Side): PatientFieldChoices => {
    const result: PatientFieldChoices = {};
    for (const [key, side] of Object.entries(choices) as [FieldChoiceKey, Side][]) {
      result[key] = side === survivorSide ? "survivor" : "merged";
    }
    return result;
  };

  const runMerge = (survivorSide: Side) => {
    setError(null);
    const survivorId = survivorSide === "A" ? patientA.id : patientB.id;
    const mergedId = survivorSide === "A" ? patientB.id : patientA.id;
    const fieldChoices = toFieldChoices(survivorSide);

    startTransition(async () => {
      const result = await mergePatients({ survivorId, mergedId, fieldChoices });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  const runDismiss = () => {
    setError(null);
    startTransition(async () => {
      const result = await dismissDuplicateCandidate({ candidateId: candidate.id });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[1fr_1.2fr_1.2fr] items-center gap-3 text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">
        <span>{t("duplicates.fieldHeader")}</span>
        <span className="text-center">{t("duplicates.patientALabel", { name: `${patientA.firstName} ${patientA.lastName}` })}</span>
        <span className="text-center">{t("duplicates.patientBLabel", { name: `${patientB.firstName} ${patientB.lastName}` })}</span>
      </div>

      {compareFields.map(({ key, label, fieldChoiceKey }) => {
        const valueA = patientA[key];
        const valueB = patientB[key];
        const differs = valueA !== valueB;
        const fieldName = `merge-${candidate.id}-${fieldChoiceKey}`;

        return (
          <div
            key={key}
            className="grid grid-cols-[1fr_1.2fr_1.2fr] items-center gap-3 border-t border-slate-100 pt-3 first:border-0 first:pt-0"
          >
            <span className="text-sm font-semibold text-slate-600">{label}</span>
            <label className="flex items-center justify-center gap-2 rounded-lg px-2 py-1.5 text-sm text-navy-800">
              {differs ? (
                <input
                  type="radio"
                  name={fieldName}
                  checked={choices[fieldChoiceKey] === "A"}
                  onChange={() => setChoice(fieldChoiceKey, "A")}
                  disabled={isPending}
                />
              ) : null}
              <span className={differs ? "font-bold" : ""}>{displayValue(key, valueA)}</span>
            </label>
            <label className="flex items-center justify-center gap-2 rounded-lg px-2 py-1.5 text-sm text-navy-800">
              {differs ? (
                <input
                  type="radio"
                  name={fieldName}
                  checked={choices[fieldChoiceKey] === "B"}
                  onChange={() => setChoice(fieldChoiceKey, "B")}
                  disabled={isPending}
                />
              ) : null}
              <span className={differs ? "font-bold" : ""}>{displayValue(key, valueB)}</span>
            </label>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <button
          type="button"
          disabled={isPending}
          onClick={() => runMerge("A")}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("duplicates.mergeBIntoA")}
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={() => runMerge("B")}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("duplicates.mergeAIntoB")}
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={runDismiss}
          className="rounded-full border border-slate-300 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-slate-500 transition hover:border-red-300 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("duplicates.dismissButton")}
        </button>
        {error ? <span className="text-xs font-medium text-red-600">{error}</span> : null}
      </div>
    </div>
  );
}
