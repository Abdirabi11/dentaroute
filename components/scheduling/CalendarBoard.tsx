"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { updateAppointmentStatus, deleteAppointment, type AppointmentDto, type ResourceDto } from "@/app/actions/scheduling";
import { AppointmentModal } from "./AppointmentModal";

// A fixed clinic-local display window — the plan's own scheduling rules
// don't ask for a fully dynamic clinic-hours window here, and `WorkingHours`
// (prisma/schema.prisma) isn't read by this board yet; 08:00-20:00 covers
// every realistic booking hour without the board needing to fetch and
// reconcile per-resource working hours just to size its own timeline.
const DAY_START_MIN = 8 * 60;
const DAY_END_MIN = 20 * 60;
const DAY_SPAN_MIN = DAY_END_MIN - DAY_START_MIN;

const APPOINTMENT_STATUS_VALUES = ["SCHEDULED", "CONFIRMED", "ARRIVED", "IN_PROGRESS", "COMPLETED", "NO_SHOW", "CANCELLED"] as const;
type AppointmentStatusValue = (typeof APPOINTMENT_STATUS_VALUES)[number];

const STATUS_BLOCK_COLOR: Record<string, string> = {
  SCHEDULED: "bg-slate-400",
  CONFIRMED: "bg-navy-800",
  ARRIVED: "bg-mint-500",
  IN_PROGRESS: "bg-gold-500",
  COMPLETED: "bg-emerald-600",
  NO_SHOW: "bg-red-400",
  CANCELLED: "bg-slate-200",
};

/** Minutes since local midnight, *in `timezone`* — never the browser's own
 * local zone, which is irrelevant to where this appointment physically
 * happens. Same reasoning every other clinic-facing timestamp display in
 * this app already applies (lib/datetime.ts's own `clinicFormatter`). */
function minutesOfDayInTimezone(iso: string, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(
    new Date(iso),
  );
  const hour = Number(parts.find((part) => part.type === "hour")!.value);
  const minute = Number(parts.find((part) => part.type === "minute")!.value);
  return hour * 60 + minute;
}

function formatTimeInTimezone(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** Pure `YYYY-MM-DD` calendar arithmetic — no real timezone involved, same
 * reasoning `getClinicDayBoundaries` (lib/datetime.ts) already gives for
 * why advancing a calendar date is never itself a DST-sensitive
 * computation the way advancing a real instant would be. */
function shiftDate(dateStr: string, deltaDays: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}

interface CalendarBoardProps {
  date: string;
  clinicTimezone: string;
  resources: ResourceDto[];
  appointments: AppointmentDto[];
  patients: { id: string; firstName: string; lastName: string }[];
}

/**
 * Task 4.3c — the daily scheduling board. Two views of the same data: a
 * proportional per-resource timeline (rows = Resources, blocks = Appointments
 * spanning their `startsAt`-`endsAt`, at-a-glance) and, below it, a plain
 * interactive list (status change + delete) — cramming those controls into
 * a handful of absolutely-positioned pixels would make them unusably small,
 * so the list is the actual place a coordinator acts on a booking.
 */
export function CalendarBoard({ date, clinicTimezone, resources, appointments, patients }: CalendarBoardProps) {
  const t = useTranslations("Scheduling");
  const statusT = useTranslations("Scheduling.status");
  const router = useRouter();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [busyAppointmentId, setBusyAppointmentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const statusLabel: Record<string, string> = Object.fromEntries(APPOINTMENT_STATUS_VALUES.map((value) => [value, statusT(value)]));

  const appointmentsByResource = new Map<string, AppointmentDto[]>();
  for (const resource of resources) appointmentsByResource.set(resource.id, []);
  for (const appointment of appointments) {
    for (const resourceId of appointment.resourceIds) {
      appointmentsByResource.get(resourceId)?.push(appointment);
    }
  }

  const hourMarks = Array.from({ length: DAY_SPAN_MIN / 60 + 1 }, (_, i) => DAY_START_MIN + i * 60);

  const handleStatusChange = (appointmentId: string, status: AppointmentStatusValue) => {
    if (status === "CANCELLED" && !window.confirm(t("confirmCancel"))) return;

    setError(null);
    setBusyAppointmentId(appointmentId);
    void updateAppointmentStatus({ appointmentId, status }).then((result) => {
      setBusyAppointmentId(null);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  const handleDelete = (appointment: AppointmentDto) => {
    const confirmed = window.confirm(t("confirmDelete", { title: appointment.title }));
    if (!confirmed) return;

    setError(null);
    setBusyAppointmentId(appointment.id);
    void deleteAppointment({ appointmentId: appointment.id }).then((result) => {
      setBusyAppointmentId(null);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link
            href={`?date=${shiftDate(date, -1)}`}
            className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
          >
            {t("previousDay")}
          </Link>
          <span className="min-w-[140px] text-center text-sm font-bold text-navy-800 tabular-nums">{date}</span>
          <Link
            href={`?date=${shiftDate(date, 1)}`}
            className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
          >
            {t("nextDay")}
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("newAppointment")}
        </button>
      </div>

      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

      {resources.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="text-sm font-semibold text-slate-500">{t("noResources")}</span>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-3xl bg-white shadow-card">
          <div className="min-w-[900px]">
            <div className="grid grid-cols-[160px_1fr] border-b-2 border-navy-800">
              <div className="px-4 py-3 text-[10px] font-bold uppercase tracking-[.14em] text-navy-800">{t("resource")}</div>
              <div className="relative flex">
                {hourMarks.map((minute) => (
                  <div
                    key={minute}
                    className="flex-1 border-l border-slate-100 px-1 py-3 text-center text-[10px] font-semibold text-slate-400"
                  >
                    {String(Math.floor(minute / 60)).padStart(2, "0")}:00
                  </div>
                ))}
              </div>
            </div>

            {resources.map((resource) => (
              <div key={resource.id} className="grid grid-cols-[160px_1fr] border-b border-slate-100 last:border-0">
                <div className="flex flex-col justify-center gap-0.5 px-4 py-4">
                  <span className="text-sm font-bold text-navy-800">{resource.name}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-[.1em] text-slate-400">{resource.kind}</span>
                </div>
                <div className="relative h-16 border-l border-slate-100">
                  {hourMarks.slice(1, -1).map((minute) => (
                    <div
                      key={minute}
                      className="absolute top-0 h-full border-l border-slate-50"
                      style={{ left: `${((minute - DAY_START_MIN) / DAY_SPAN_MIN) * 100}%` }}
                    />
                  ))}
                  {(appointmentsByResource.get(resource.id) ?? []).map((appointment) => {
                    const startMin = Math.max(minutesOfDayInTimezone(appointment.startsAt, clinicTimezone), DAY_START_MIN);
                    const endMin = Math.min(minutesOfDayInTimezone(appointment.endsAt, clinicTimezone) || DAY_END_MIN, DAY_END_MIN);
                    const left = ((startMin - DAY_START_MIN) / DAY_SPAN_MIN) * 100;
                    const width = Math.max(((endMin - startMin) / DAY_SPAN_MIN) * 100, 1.5);
                    return (
                      <div
                        key={appointment.id}
                        title={`${appointment.title} — ${appointment.patient.firstName} ${appointment.patient.lastName}`}
                        className={`absolute top-2 flex h-12 items-center overflow-hidden rounded-md px-2 text-[10px] font-bold text-white shadow-sm ${
                          STATUS_BLOCK_COLOR[appointment.status] ?? "bg-slate-400"
                        }`}
                        style={{ left: `${left}%`, width: `${width}%` }}
                      >
                        <span className="truncate">{appointment.title}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm text-slate-500">{t("listHeading")}</span>
        {appointments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <span className="text-sm font-semibold text-slate-500">{t("emptyState")}</span>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {appointments.map((appointment) => {
              const resourceNames = appointment.resourceIds
                .map((id) => resources.find((resource) => resource.id === id)?.name)
                .filter(Boolean)
                .join(", ");
              const isBusy = busyAppointmentId === appointment.id;
              return (
                <li key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-white px-6 py-4 shadow-card">
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-navy-800">{appointment.title}</span>
                    <span className="text-xs text-slate-400">
                      {appointment.patient.firstName} {appointment.patient.lastName} · {formatTimeInTimezone(appointment.startsAt, clinicTimezone)}
                      –{formatTimeInTimezone(appointment.endsAt, clinicTimezone)} · {resourceNames}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={appointment.status}
                      onChange={(e) => handleStatusChange(appointment.id, e.target.value as AppointmentStatusValue)}
                      // Cancelling released the slot, so it's final (see
                      // `updateAppointmentStatus`).
                      disabled={isBusy || appointment.status === "CANCELLED"}
                      className="rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {APPOINTMENT_STATUS_VALUES.map((status) => (
                        <option key={status} value={status}>
                          {statusLabel[status]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDelete(appointment)}
                      disabled={isBusy}
                      className="rounded-full border border-red-300 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("deleteAction")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {isModalOpen ? (
        <AppointmentModal date={date} resources={resources} patients={patients} onClose={() => setIsModalOpen(false)} />
      ) : null}
    </div>
  );
}
