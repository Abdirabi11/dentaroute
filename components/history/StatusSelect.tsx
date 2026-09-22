"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { updateTreatmentStatus } from "@/app/actions/treatments";
import { EDITABLE_STATUS_VALUES } from "@/lib/validation/treatment-schema";

// Same values `updateTreatmentStatusSchema` (lib/validation/treatment-
// schema.ts) accepts — imported, not re-declared, so this dropdown's
// options and the server-side allow-list can't drift apart.
const STATUS_OPTIONS = EDITABLE_STATUS_VALUES;

const STATUS_STYLE: Record<string, string> = {
  DRAFT: "border-slate-200 bg-slate-50 text-slate-500",
  SENT: "border-[#2BB3C8]/30 bg-[#2BB3C8]/10 text-[#1B7F8F]",
  ACCEPTED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  DECLINED: "border-red-200 bg-red-50 text-red-600",
  EXPIRED: "border-slate-200 bg-slate-50 text-slate-400",
};

interface StatusSelectProps {
  id: string;
  status: string;
}

/** Inline status editor — changing the value calls `updateTreatmentStatus`
 * directly from the `onChange` handler, wrapped in `startTransition`. That
 * action calls `revalidatePath("/history")` server-side, so the row's own
 * badge styling updates as soon as the transition resolves — no local
 * state or manual refetch needed. */
export function StatusSelect({ id, status }: StatusSelectProps) {
  const tStatus = useTranslations("PlanStatus");
  const statusLabel: Record<string, string> = {
    DRAFT: tStatus("DRAFT"),
    SENT: tStatus("SENT"),
    ACCEPTED: tStatus("ACCEPTED"),
    DECLINED: tStatus("DECLINED"),
    EXPIRED: tStatus("EXPIRED"),
  };
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // `status` can be EXPIRED even though that's not one of the options a
  // user can pick here (no UI ever sets it — see EDITABLE_STATUSES in
  // app/actions/treatments.ts) — add it as a selectable value only when
  // it's the row's current status, so the <select> shows the real value
  // instead of silently falling back to its first option.
  const options = STATUS_OPTIONS.includes(status as (typeof STATUS_OPTIONS)[number])
    ? STATUS_OPTIONS
    : [status, ...STATUS_OPTIONS];

  return (
    // A Fragment, not a wrapping element: `history/page.tsx` already
    // renders this inside its own `flex flex-col` span (to stack it above
    // the Expired badge) — a second flex-col wrapper here would just be
    // redundant nesting around the same two-item stack.
    <>
      <select
        value={status}
        disabled={isPending}
        onChange={(e) => {
          // Cast, not a runtime guarantee: a native <select>'s value is
          // always a plain `string` to TypeScript, even though every
          // `<option>` here comes from `STATUS_OPTIONS`/the current
          // `status` prop. `updateTreatmentStatusSchema` is what actually
          // enforces this at runtime — the cast only satisfies the
          // compiler for a value that's already constrained by the DOM.
          const newStatus = e.target.value as (typeof STATUS_OPTIONS)[number];
          setError(null);
          startTransition(async () => {
            const result = await updateTreatmentStatus({ id, newStatus });
            if ("error" in result) {
              setError(result.error);
            }
          });
        }}
        className={`w-fit cursor-pointer rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] transition disabled:cursor-wait disabled:opacity-50 ${
          STATUS_STYLE[status] ?? STATUS_STYLE.DRAFT
        }`}
      >
        {options.map((s) => (
          <option key={s} value={s}>
            {statusLabel[s] ?? s}
          </option>
        ))}
      </select>
      {error ? <span className="text-[10px] font-medium text-red-600">{error}</span> : null}
    </>
  );
}
