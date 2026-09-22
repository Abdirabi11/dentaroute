"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { TodayLegDto } from "@/app/actions/operations";

function FlightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-1 .1-1.4.4l-.9.9c-.4.4-.2 1.1.3 1.3L9 11l-2 2H4l-1.5 1.5L6 16l2.5 2.5L10 17v-3l2-2 2.2 6.2c.2.5.9.7 1.3.3l.9-.9c.3-.4.5-.9.4-1.4Z" />
    </svg>
  );
}

function TransferIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 17h14" />
      <path d="M6 17V9a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <circle cx="8" cy="19" r="1.5" />
      <circle cx="16" cy="19" r="1.5" />
    </svg>
  );
}

/**
 * *** CRITICAL (Task 18 Step 2): every leg's `scheduledAt` is formatted
 * against *that leg's own* `timezone` (`airportTz` for a flight,
 * `timezone` for a transfer) — never `clinicFormatter` (lib/datetime.ts),
 * which hardcodes the clinic's own zone and would silently show the wrong
 * wall-clock time for a leg scheduled somewhere else. This is a plain,
 * direct `Intl.DateTimeFormat` call per leg, exactly like
 * `OperationsListTable.tsx`'s own `formatLegTime` already does. ***
 */
function formatLegTime(iso: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

function LegCard({ leg, locale }: { leg: TodayLegDto; locale: string }) {
  const t = useTranslations("Operations");
  const isFlight = leg.kind === "flight";

  const flightDirectionLabel: Record<string, string> = {
    ARRIVAL: t("form.flightDirectionFull.ARRIVAL"),
    DEPARTURE: t("form.flightDirectionFull.DEPARTURE"),
    CONNECTION: t("form.flightDirectionFull.CONNECTION"),
  };
  const transferTypeLabel: Record<string, string> = {
    AIRPORT_PICKUP: t("form.transferType.AIRPORT_PICKUP"),
    AIRPORT_DROPOFF: t("form.transferType.AIRPORT_DROPOFF"),
    HOTEL_TO_CLINIC: t("form.transferType.HOTEL_TO_CLINIC"),
    CLINIC_TO_HOTEL: t("form.transferType.CLINIC_TO_HOTEL"),
    OTHER: t("todayBoard.transferTypeOther"),
  };

  return (
    <Link
      href={`/operations/${leg.operationId}`}
      className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-card transition hover:border-navy-800/20 hover:bg-navy-50"
    >
      <span className="flex flex-col items-center">
        <span className="text-lg font-black tabular-nums text-navy-800">{formatLegTime(leg.scheduledAt, leg.timezone, locale)}</span>
        <span className="text-[10px] font-semibold uppercase tracking-[.08em] text-slate-400">{leg.timezone}</span>
      </span>

      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
          isFlight ? "bg-navy-800 text-gold-300" : "bg-mint-100 text-mint-700"
        }`}
      >
        {isFlight ? <FlightIcon /> : <TransferIcon />}
      </span>

      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-bold text-navy-800">{leg.patient.fullName}</span>
        {leg.kind === "flight" ? (
          <span className="truncate text-xs text-slate-500">
            {flightDirectionLabel[leg.direction] ?? leg.direction} · {leg.flightNumber}
            {leg.airline ? ` (${leg.airline})` : ""} · {leg.airportCode}
          </span>
        ) : (
          <span className="truncate text-xs text-slate-500">
            {transferTypeLabel[leg.type] ?? leg.type}
            {leg.driverName ? ` · ${t("todayBoard.driver", { name: leg.driverName })}` : ""}
            {leg.driverPhone ? ` (${leg.driverPhone})` : ""}
            {leg.vehicleDetail ? ` · ${leg.vehicleDetail}` : ""}
          </span>
        )}
        {leg.hotelName ? <span className="truncate text-xs text-slate-400">{leg.hotelName}</span> : null}
      </span>

      <span
        className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.08em] ${
          isFlight ? "bg-navy-50 text-navy-800" : "bg-mint-50 text-mint-700"
        }`}
      >
        {isFlight ? t("todayBoard.flightBadge") : t("todayBoard.transferBadge")}
      </span>
    </Link>
  );
}

export function TodayBoard({ legs }: { legs: TodayLegDto[] }) {
  const t = useTranslations("Operations.todayBoard");
  const locale = useLocale();

  if (legs.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("nothingScheduled")}</span>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {legs.map((leg) => (
        <li key={`${leg.kind}-${leg.id}`}>
          <LegCard leg={leg} locale={locale} />
        </li>
      ))}
    </ul>
  );
}
