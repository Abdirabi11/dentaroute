"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { formatMinor } from "@/lib/pricing";
import { rescueRottingLeads, type MoneyOnTableDto } from "@/app/actions/rescue";

/**
 * "Money on the table": the value of offers sitting on neglected leads
 * (lib/services/rescue.ts), per currency, and one button that moves those
 * leads to the best-performing agent after a confirmation.
 */
export function MoneyOnTableWidget({ data }: { data: MoneyOnTableDto }) {
  const t = useTranslations("Owner.rescue");
  const format = useFormatter();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (data.leadCount === 0) {
    return (
      <section className="mb-8 rounded-3xl border-2 border-emerald-200 bg-white p-6 dark:border-emerald-500/40 dark:bg-card">
        <p className="m-0 text-2xl font-bold text-emerald-600">{done ?? t("nothing")}</p>
      </section>
    );
  }

  const amounts = data.totals.map((total) => formatMinor(total.totalMinor, total.currency));

  const rescue = () =>
    startTransition(async () => {
      setError(null);
      const result = await rescueRottingLeads({});
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setConfirming(false);
      setDone(t("done", { count: result.data.moved, rescuer: result.data.rescuerName }));
      router.refresh();
    });

  return (
    <section aria-labelledby="money-on-table" className="mb-8 rounded-3xl border-4 border-red-500 bg-red-50 p-6 sm:p-8 dark:border-red-500/70 dark:bg-red-950/40">
      <h2 id="money-on-table" className="m-0 text-xl font-bold uppercase tracking-[.08em] text-red-700 dark:text-red-300">
        {t("title")}
      </h2>
      <p className="m-0 mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
        {amounts.map((amount) => (
          <span key={amount} className="text-5xl font-black tabular-nums text-red-700 sm:text-6xl dark:text-red-300">
            {amount}
          </span>
        ))}
      </p>
      <p className="m-0 mt-3 text-2xl font-bold text-slate-900 [text-wrap:pretty] dark:text-foreground">
        {t("headline", { amounts: format.list(amounts, { type: "conjunction" }), count: data.leadCount })}
      </p>

      {done ? <p className="m-0 mt-4 text-xl font-bold text-emerald-700 dark:text-emerald-400">{done}</p> : null}
      {error && !confirming ? (
        <p role="alert" className="m-0 mt-4 text-lg font-semibold text-red-700">
          {error}
        </p>
      ) : null}

      {data.rescuer && data.rescuableCount > 0 ? (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
          className="mt-6 min-h-16 w-full rounded-2xl bg-red-600 px-6 text-2xl font-black text-white shadow-sm transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-300 sm:w-auto"
        >
          🚀 {t("rescueButton", { count: data.rescuableCount })}
        </button>
      ) : (
        <p className="m-0 mt-4 text-lg font-semibold text-slate-600 dark:text-muted-foreground">
          {data.rescuer ? t("allWithRescuer", { rescuer: data.rescuer.name }) : t("noRescuer")}
        </p>
      )}

      {confirming && data.rescuer ? (
        <ConfirmRescue
          count={data.rescuableCount}
          rescuer={data.rescuer.name}
          pending={pending}
          error={error}
          onConfirm={rescue}
          onCancel={() => setConfirming(false)}
        />
      ) : null}
    </section>
  );
}

function ConfirmRescue({
  count,
  rescuer,
  pending,
  error,
  onConfirm,
  onCancel,
}: {
  count: number;
  rescuer: string;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("Owner.rescue");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/50 px-4" role="dialog" aria-modal="true" aria-labelledby="rescue-confirm-title">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-card sm:p-8 dark:bg-card">
        <h3 id="rescue-confirm-title" className="m-0 text-2xl font-extrabold text-slate-900 dark:text-foreground">
          {t("confirmTitle")}
        </h3>
        <p className="m-0 mt-3 text-lg text-slate-700 [text-wrap:pretty] dark:text-muted-foreground">{t("confirmBody", { count, rescuer })}</p>
        {error ? (
          <p role="alert" className="m-0 mt-3 text-base font-semibold text-red-600">
            {error}
          </p>
        ) : null}
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="min-h-14 rounded-2xl border-2 border-slate-300 bg-white px-4 text-lg font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-border dark:bg-transparent dark:text-foreground"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            autoFocus
            className="min-h-14 rounded-2xl bg-red-600 px-4 text-lg font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
          >
            {pending ? t("rescuing") : t("confirm", { count })}
          </button>
        </div>
      </div>
    </div>
  );
}
