"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { revertMerge } from "@/app/actions/duplicates";

export interface RevertMergeButtonProps {
  mergeId: string;
  /** Precomputed by `listPatientMerges` (lib/services/duplicates.ts) —
   * mirrors `revertMerge`'s own diff check, so the button can warn/disable
   * *before* a click, not just report the same rejection after one. */
  blocked: boolean;
}

export function RevertMergeButton({ mergeId, blocked }: RevertMergeButtonProps) {
  const t = useTranslations("Patients");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleRevert = () => {
    setError(null);
    startTransition(async () => {
      const result = await revertMerge({ mergeId });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleRevert}
        disabled={blocked || isPending}
        title={blocked ? t("revert.blockedTooltip") : undefined}
        className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-300"
      >
        {isPending ? t("revert.revertingButton") : t("revert.revertButton")}
      </button>
      {blocked ? <span className="text-[10px] font-semibold text-red-500">{t("revert.blockedBadge")}</span> : null}
      {error ? <span className="text-[10px] font-medium text-red-600">{error}</span> : null}
    </div>
  );
}
