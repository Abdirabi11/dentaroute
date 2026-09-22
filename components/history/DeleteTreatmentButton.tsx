"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { deleteTreatmentPlan } from "@/app/actions/treatments";

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

interface DeleteTreatmentButtonProps {
  id: string;
  patientName: string;
}

/**
 * SEC-07: `deleteTreatmentPlan` is a soft delete now (sets `deletedAt`,
 * doesn't run a real `DELETE`) — this still confirms before calling it,
 * since it still immediately and irreversibly (from this UI's perspective;
 * there's no restore feature yet) removes the plan from every list an
 * agent can see. `deleteTreatmentPlan` itself calls
 * `revalidatePath("/history")`, so wrapping the call in `startTransition`
 * is enough to get the row to disappear from the list the instant the
 * delete completes, no manual refetch or local state needed.
 */
export function DeleteTreatmentButton({ id, patientName }: DeleteTreatmentButtonProps) {
  const t = useTranslations("History");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleDelete = () => {
    const confirmed = window.confirm(t("deleteConfirm", { name: patientName || t("thisPatient") }));
    if (!confirmed) return;

    setError(null);
    startTransition(async () => {
      const result = await deleteTreatmentPlan({ id });
      if ("error" in result) {
        setError(result.error);
      }
    });
  };

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={handleDelete}
        disabled={isPending}
        title={t("deleteTooltip")}
        className="inline-flex items-center justify-center rounded-full border border-red-200 p-2 text-red-500 transition hover:border-red-300 hover:bg-red-50 disabled:opacity-50"
      >
        <TrashIcon />
      </button>
      {error ? <span className="text-[10px] font-medium text-red-600">{error}</span> : null}
    </span>
  );
}
