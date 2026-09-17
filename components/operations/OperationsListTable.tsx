"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import type { OperationListRowDto } from "@/app/actions/operations";

const ROW_COLS = "grid-cols-[1.2fr_130px_1.3fr_1.3fr]";

const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: "Scheduled",
  CONFIRMED: "Confirmed",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

const STATUS_COLOR: Record<string, string> = {
  SCHEDULED: "bg-slate-100 text-slate-600",
  CONFIRMED: "bg-mint-100 text-mint-700",
  IN_PROGRESS: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-navy-800 text-white",
  CANCELLED: "bg-red-100 text-red-600",
};

const FLIGHT_DIRECTION_LABEL: Record<string, string> = {
  ARRIVAL: "Arr",
  DEPARTURE: "Dep",
  CONNECTION: "Conn",
};

export interface OperationsListTableProps {
  rows: OperationListRowDto[];
  total: number;
  page: number;
  perPage: number;
}

/**
 * Each leg is formatted in *its own* `airportTz`/`timezone` — never
 * `clinicFormatter` (which hardcodes the clinic's zone) and never the
 * viewer's own browser zone. This is the Operations module's first-ever
 * timezone-crossing display, and the whole reason `plan-phase2.md` §6.1
 * flagged this class of bug ahead of time.
 */
function formatLegTime(iso: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

function FlightsSummary({ flights, locale }: { flights: OperationListRowDto["flights"]; locale: string }) {
  if (flights.length === 0) return <span className="text-sm text-slate-400">No flights</span>;

  const next = flights.find((flight) => new Date(flight.scheduledAt) >= new Date()) ?? flights[0];
  return (
    <span className="flex flex-col">
      <span className="text-sm font-semibold text-slate-600">
        {flights.length} flight{flights.length === 1 ? "" : "s"}
      </span>
      <span className="text-xs text-slate-400 tabular-nums">
        Next: {FLIGHT_DIRECTION_LABEL[next.direction] ?? next.direction} {next.airportCode} ·{" "}
        {formatLegTime(next.scheduledAt, next.airportTz, locale)}
      </span>
    </span>
  );
}

function TransfersSummary({ transfers, locale }: { transfers: OperationListRowDto["transfers"]; locale: string }) {
  if (transfers.length === 0) return <span className="text-sm text-slate-400">No transfers</span>;

  const next = transfers.find((transfer) => new Date(transfer.scheduledAt) >= new Date()) ?? transfers[0];
  return (
    <span className="flex flex-col">
      <span className="text-sm font-semibold text-slate-600">
        {transfers.length} transfer{transfers.length === 1 ? "" : "s"}
      </span>
      <span className="text-xs text-slate-400 tabular-nums">Next: {formatLegTime(next.scheduledAt, next.timezone, locale)}</span>
    </span>
  );
}

export function OperationsListTable({ rows, total, page, perPage }: OperationsListTableProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locale = useLocale();

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const pageHref = (targetPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(targetPage));
    return `${pathname}?${params.toString()}`;
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">No operations scheduled yet</span>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-hidden rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Patient</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Status</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Flights</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Transfers</span>
        </div>
        <ul>
          {rows.map((operation, i) => (
            <li
              key={operation.id}
              className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
                i < rows.length - 1 ? "border-b border-slate-100" : ""
              }`}
            >
              <Link href={`/operations/${operation.id}`} className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold text-navy-800 transition hover:text-[#1B4A93] hover:underline">
                  {operation.patient.fullName}
                </span>
                <span className="truncate text-xs text-slate-400">{operation.hotelName || "No hotel set"}</span>
              </Link>

              <span
                className={`w-fit rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[.06em] ${
                  STATUS_COLOR[operation.status] ?? "bg-slate-100 text-slate-600"
                }`}
              >
                {STATUS_LABEL[operation.status] ?? operation.status}
              </span>

              <FlightsSummary flights={operation.flights} locale={locale} />
              <TransfersSummary transfers={operation.transfers} locale={locale} />
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs font-semibold text-slate-400">
          Page {page} of {totalPages} · {total} operation{total === 1 ? "" : "s"}
        </span>
        <div className="flex items-center gap-2">
          <Link
            href={pageHref(page - 1)}
            aria-disabled={!hasPrev}
            tabIndex={hasPrev ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasPrev ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            ← Previous
          </Link>
          <Link
            href={pageHref(page + 1)}
            aria-disabled={!hasNext}
            tabIndex={hasNext ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasNext ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            Next →
          </Link>
        </div>
      </div>
    </div>
  );
}
