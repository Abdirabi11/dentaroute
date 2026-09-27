"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { OperationDetailDto } from "@/app/actions/operations";

type TravelView = "surgery" | "flights" | "transfers";

interface ProfileTravelTabProps {
  /** The lead's linked patient — trips hang off the patient record. */
  patientId: string;
  isPatient: boolean;
  operations: OperationDetailDto[];
  view: TravelView;
}

const CARD = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-border dark:bg-card";
const LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";

/**
 * The unified dashboard's Surgery Plan / Flight Info / Transfer Info tabs —
 * three read views over the same `Operation` rows (a trip: hotel, the plan
 * it carries out, and its flight/transfer legs). Editing stays on the
 * existing `/operations/[id]` form; scheduling a trip needs a WON lead.
 */
export function ProfileTravelTab({ patientId, isPatient, operations, view }: ProfileTravelTabProps) {
  const t = useTranslations("Leads.travel");
  const tOps = useTranslations("Operations");
  const format = useFormatter();

  const statusLabel: Record<string, string> = {
    SCHEDULED: tOps("status.SCHEDULED"),
    CONFIRMED: tOps("status.CONFIRMED"),
    IN_PROGRESS: tOps("status.IN_PROGRESS"),
    COMPLETED: tOps("status.COMPLETED"),
    CANCELLED: tOps("status.CANCELLED"),
  };
  const flightDirectionLabel: Record<string, string> = {
    ARRIVAL: tOps("form.flightDirectionFull.ARRIVAL"),
    DEPARTURE: tOps("form.flightDirectionFull.DEPARTURE"),
    CONNECTION: tOps("form.flightDirectionFull.CONNECTION"),
  };
  const transferTypeLabel: Record<string, string> = {
    AIRPORT_PICKUP: tOps("form.transferType.AIRPORT_PICKUP"),
    AIRPORT_DROPOFF: tOps("form.transferType.AIRPORT_DROPOFF"),
    HOTEL_TO_CLINIC: tOps("form.transferType.HOTEL_TO_CLINIC"),
    CLINIC_TO_HOTEL: tOps("form.transferType.CLINIC_TO_HOTEL"),
    OTHER: tOps("todayBoard.transferTypeOther"),
  };

  const when = (iso: string, timeZone: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone });

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm font-semibold text-slate-500">{t(`${view}Intro`)}</span>
      {isPatient ? (
        <Link
          href={`/operations/new?patientId=${patientId}`}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("scheduleTrip")}
        </Link>
      ) : (
        <span className="text-xs text-slate-400">{t("wonFirst")}</span>
      )}
    </div>
  );

  if (operations.length === 0) {
    return (
      <div className={`${CARD} flex flex-col gap-4`}>
        {header}
        <p className="text-sm text-slate-400">{t("noTrips")}</p>
      </div>
    );
  }

  if (view === "surgery") {
    return (
      <div className="flex flex-col gap-4">
        <div className={CARD}>{header}</div>
        {operations.map((operation) => (
          <div key={operation.id} className={`${CARD} grid gap-4 sm:grid-cols-2`}>
            <div>
              <p className={LABEL}>{tOps("form.status")}</p>
              <p className="m-0 text-sm font-bold text-navy-800 dark:text-foreground">{statusLabel[operation.status] ?? operation.status}</p>
            </div>
            <div>
              <p className={LABEL}>{t("plan")}</p>
              <p className="m-0 text-sm text-navy-800 dark:text-foreground">{operation.treatmentPlan?.title ?? "—"}</p>
            </div>
            <div>
              <p className={LABEL}>{tOps("form.hotel")}</p>
              <p className="m-0 text-sm text-navy-800 dark:text-foreground">
                {operation.hotel?.name ?? tOps("table.noHotelSet")}
                {operation.roomType ? ` · ${operation.roomType}` : ""}
              </p>
            </div>
            <div>
              <p className={LABEL}>{t("legs")}</p>
              <p className="m-0 text-sm text-navy-800 dark:text-foreground">
                {tOps("table.flightCount", { count: operation.flights.length })} ·{" "}
                {tOps("table.transferCount", { count: operation.transfers.length })}
              </p>
            </div>
            {operation.notes ? (
              <div className="sm:col-span-2">
                <p className={LABEL}>{tOps("form.notes")}</p>
                <p className="m-0 whitespace-pre-wrap text-sm text-navy-800 dark:text-foreground">{operation.notes}</p>
              </div>
            ) : null}
            <Link href={`/operations/${operation.id}`} className="text-xs font-bold text-navy-800 hover:underline dark:text-foreground">
              {t("openTrip")}
            </Link>
          </div>
        ))}
      </div>
    );
  }

  const legs =
    view === "flights"
      ? operations.flatMap((operation) =>
          operation.flights.map((flight) => ({
            id: flight.id,
            operationId: operation.id,
            title: `${flightDirectionLabel[flight.direction] ?? flight.direction} · ${flight.flightNumber}${flight.airline ? ` (${flight.airline})` : ""}`,
            detail: flight.airportCode,
            at: when(flight.scheduledAt, flight.airportTz),
          })),
        )
      : operations.flatMap((operation) =>
          operation.transfers.map((transfer) => ({
            id: transfer.id,
            operationId: operation.id,
            title: transferTypeLabel[transfer.type] ?? transfer.type,
            detail: [transfer.driverName, transfer.driverPhone, transfer.vehicleDetail].filter(Boolean).join(" · ") || null,
            at: when(transfer.scheduledAt, transfer.timezone),
          })),
        );

  return (
    <div className={`${CARD} flex flex-col gap-4`}>
      {header}
      {legs.length === 0 ? (
        <p className="text-sm text-slate-400">{view === "flights" ? tOps("table.noFlights") : tOps("table.noTransfers")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {legs.map((leg) => (
            <li key={leg.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-4 py-3 dark:border-border">
              <div className="flex flex-col">
                <span className="text-sm font-bold text-navy-800 dark:text-foreground">{leg.title}</span>
                {leg.detail ? <span className="text-xs text-slate-400">{leg.detail}</span> : null}
              </div>
              <Link href={`/operations/${leg.operationId}`} className="text-sm font-semibold text-navy-800 tabular-nums hover:underline dark:text-foreground">
                {leg.at}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
