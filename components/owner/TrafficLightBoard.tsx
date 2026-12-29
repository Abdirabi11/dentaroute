"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { formatMinor } from "@/lib/pricing";
import type { OwnerBoardDto } from "@/app/actions/owner";
import type { AgentLightRow } from "@/lib/services/owner";

/** How often the board re-reads itself — it's meant to sit open all day. */
const REFRESH_MS = 60_000;

const TILE_STYLE: Record<AgentLightRow["light"], string> = {
  RED: "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-300",
  // White on yellow is unreadable; near-black keeps the contrast high.
  YELLOW: "bg-amber-400 text-slate-950 hover:bg-amber-500 focus-visible:ring-amber-200",
  GREEN: "bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-300",
};

/**
 * The owner's one-glance board: three giant clinic numbers, then one solid
 * red / yellow / green tile per agent with the reason in plain words.
 * Tapping a tile opens that agent's leads. Refreshes itself every minute.
 * `thingsToCheck` (the overnight audit's cards) sits above the counters,
 * `moneyOnTable` (the one-tap rescue) right below them.
 */
export function TrafficLightBoard({
  board,
  thingsToCheck,
  moneyOnTable,
}: {
  board: OwnerBoardDto;
  thingsToCheck?: React.ReactNode;
  moneyOnTable?: React.ReactNode;
}) {
  const t = useTranslations("Owner");
  const format = useFormatter();
  const router = useRouter();

  useEffect(() => {
    const interval = window.setInterval(() => router.refresh(), REFRESH_MS);
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [router]);

  const needAttention = board.agents.filter((agent) => agent.light !== "GREEN").length;

  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-4xl font-extrabold tracking-[-.02em] text-slate-900 sm:text-5xl dark:text-foreground">{t("title")}</h1>
          <p className={`m-0 mt-2 text-2xl font-bold ${needAttention > 0 ? "text-red-600" : "text-emerald-600"}`}>
            {needAttention > 0 ? t("needAttention", { count: needAttention }) : t("allGood")}
          </p>
        </div>
        <p className="m-0 text-lg font-medium text-slate-500">
          {t("updated", { time: format.dateTime(new Date(board.generatedAt), { hour: "2-digit", minute: "2-digit" }) })}
        </p>
      </div>

      {thingsToCheck}

      {/* Clinic-wide counters */}
      <section className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Counter label={t("newToday")} tone="navy">
          {board.newToday}
        </Counter>
        <Counter label={t("waitingForCall")} tone={board.waitingForCall > 0 ? "orange" : "navy"}>
          {board.waitingForCall}
        </Counter>
        <Counter label={t("moneyWaiting")} tone="green">
          {board.moneyWaiting.length === 0 ? (
            t("noMoneyWaiting")
          ) : (
            <span className="flex flex-col gap-1">
              {board.moneyWaiting.map((group) => (
                <span key={group.currency}>{formatMinor(group.totalMinor, group.currency)}</span>
              ))}
            </span>
          )}
        </Counter>
      </section>

      {moneyOnTable}

      {/* One tile per agent */}
      {board.agents.length === 0 ? (
        <p className="rounded-3xl bg-white p-10 text-center text-2xl font-bold text-slate-500">{t("noAgents")}</p>
      ) : (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {board.agents.map((agent) => (
            <AgentTile key={agent.agentId} agent={agent} />
          ))}
        </section>
      )}
    </main>
  );
}

const COUNTER_TONE = {
  navy: "text-navy-800 dark:text-foreground",
  orange: "text-orange-600",
  green: "text-emerald-600",
} as const;

function Counter({ label, tone, children }: { label: string; tone: keyof typeof COUNTER_TONE; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border-2 border-slate-200 bg-white p-6 dark:border-border dark:bg-card">
      <p className="m-0 text-xl font-bold uppercase tracking-[.08em] text-slate-500">{label}</p>
      <p className={`m-0 mt-2 text-5xl font-black leading-tight tabular-nums sm:text-6xl ${COUNTER_TONE[tone]}`}>{children}</p>
    </div>
  );
}

function AgentTile({ agent }: { agent: AgentLightRow }) {
  const t = useTranslations("Owner");

  // The one reason that decided the colour, in the same order as the rules.
  const reasons: string[] = [];
  if (agent.light === "RED") {
    if (agent.rotting > 0) reasons.push(t("reason.rotting", { count: agent.rotting }));
    if (agent.tooManyBreaches) reasons.push(t("reason.breaches", { count: agent.breachesToday }));
  } else if (agent.light === "YELLOW") {
    reasons.push(t("reason.overdue", { count: agent.overdue }));
  } else {
    reasons.push(t("reason.clear"));
  }

  return (
    <Link
      href={`/leads?view=all&agentId=${agent.agentId}`}
      aria-label={`${agent.name}: ${t(`light.${agent.light}`)} — ${reasons.join(", ")}`}
      className={`group flex min-h-[200px] flex-col justify-between rounded-3xl p-6 shadow-sm transition focus-visible:outline-none focus-visible:ring-4 ${TILE_STYLE[agent.light]}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-3xl font-extrabold leading-tight sm:text-4xl">{agent.name}</span>
        <ChevronRight size={32} aria-hidden="true" className="mt-1 shrink-0 opacity-70 transition group-hover:translate-x-1" />
      </div>
      <div>
        {reasons.map((reason) => (
          <p key={reason} className="m-0 text-2xl font-black uppercase leading-tight tracking-[.02em] sm:text-3xl">
            {reason}
          </p>
        ))}
        <p className="m-0 mt-2 text-lg font-semibold opacity-85">{t("tileFooter", { open: agent.openLeads, newToday: agent.newToday })}</p>
      </div>
    </Link>
  );
}
