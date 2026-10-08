"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { askAgent, dismissAlert, type AuditAlertDto, type ThingsToCheckDto } from "@/app/actions/audit";
import type { SafeActionResult } from "@/lib/safe-action";

/**
 * "Things to check" — the overnight audit's findings (lib/services/audit.ts)
 * as at most three cards on the owner's board. Each card says what looked
 * wrong and offers two moves: ask the agent to explain (creates a task for
 * them) or dismiss. Renders nothing when there's nothing to check.
 */
export function ThingsToCheck({ data }: { data: ThingsToCheckDto }) {
  const t = useTranslations("Owner.audit");
  if (data.alerts.length === 0) return null;

  return (
    <section aria-labelledby="things-to-check" className="mb-8">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="things-to-check" className="m-0 text-2xl font-extrabold text-slate-900 dark:text-foreground">
          {t("title")}
        </h2>
        {data.openCount > data.alerts.length ? (
          <p className="m-0 text-lg font-medium text-slate-500">{t("moreWaiting", { count: data.openCount - data.alerts.length })}</p>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {data.alerts.map((alert) => (
          <AlertCard key={alert.id} alert={alert} />
        ))}
      </div>
    </section>
  );
}

function AlertCard({ alert }: { alert: AuditAlertDto }) {
  const t = useTranslations("Owner.audit");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const lead = alert.lead?.name ?? "—";
  const { finding } = alert;
  const evidence =
    finding.rule === "GHOST_CALL"
      ? t("evidence.GHOST_CALL", { calls: finding.evidence.calls, seconds: finding.evidence.maxSeconds, lead })
      : t("evidence.FAKE_PROGRESS", { stage: finding.evidence.stageName, hours: finding.evidence.lookbackHours, lead });

  const run = (action: (input: { alertId: string }) => Promise<SafeActionResult<unknown>>) =>
    startTransition(async () => {
      setError(null);
      const result = await action({ alertId: alert.id });
      if ("error" in result) setError(result.error);
      else router.refresh();
    });

  return (
    <article className="flex flex-col gap-4 rounded-3xl border-2 border-amber-300 bg-white p-6 dark:border-amber-500/60 dark:bg-card">
      <div>
        <p className="m-0 text-sm font-bold uppercase tracking-[.12em] text-amber-700 dark:text-amber-400">{t(`rule.${finding.rule}`)}</p>
        <p className="m-0 mt-1 text-2xl font-extrabold leading-tight text-slate-900 dark:text-foreground">{alert.agent.name}</p>
      </div>
      <p className="m-0 text-lg leading-snug text-slate-700 [text-wrap:pretty] dark:text-muted-foreground">{evidence}</p>
      {alert.lead ? (
        <Link href={`/leads/${alert.lead.id}`} className="text-base font-semibold text-navy-800 underline dark:text-foreground">
          {t("openLead", { lead: alert.lead.name })}
        </Link>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-base font-semibold text-red-600">
          {error}
        </p>
      ) : null}
      <div className="mt-auto grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(askAgent)}
          className="min-h-14 rounded-2xl bg-navy-800 px-4 text-lg font-bold text-white transition hover:bg-navy-700 disabled:opacity-50"
        >
          🕵️ {t("askAgent")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(dismissAlert)}
          className="min-h-14 rounded-2xl border-2 border-slate-300 bg-white px-4 text-lg font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-border dark:bg-transparent dark:text-foreground dark:hover:bg-white/5"
        >
          {t("dismiss")}
        </button>
      </div>
    </article>
  );
}
