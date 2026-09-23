"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createAppointmentAction, type ResourceDto } from "@/app/actions/scheduling";

const FIELD_INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50";
const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";

interface AppointmentModalProps {
  /** The board's own currently-viewed date (`YYYY-MM-DD`) — pre-fills the
   * new appointment's date so a coordinator booking from a specific day's
   * board doesn't have to re-pick it. */
  date: string;
  resources: ResourceDto[];
  patients: { id: string; firstName: string; lastName: string }[];
  onClose: () => void;
}

/**
 * Task 4.3c — the booking form. A single `resourceId` select (not
 * multi-select) matching this task's own spec exactly, even though the
 * underlying `createAppointmentAction`/`Appointment.resources` relation
 * supports booking more than one resource at once (e.g. a doctor and a
 * chair together) — wrapped as a one-element array when calling the
 * action, ready for a future multi-select without an action-layer change.
 *
 * `startsAt`/`endsAt` are plain `<input type="datetime-local">` values,
 * sent to the server exactly as typed — the *server* is what converts them
 * into a real UTC instant, in the *clinic's* own timezone
 * (`createAppointmentAction`'s own `zonedDateTimeToUtc` call), not this
 * component; a browser's `datetime-local` value carries no timezone
 * information of its own to convert with client-side anyway.
 */
export function AppointmentModal({ date, resources, patients, onClose }: AppointmentModalProps) {
  const t = useTranslations("Scheduling");
  const router = useRouter();
  const [patientId, setPatientId] = useState(patients[0]?.id ?? "");
  const [resourceId, setResourceId] = useState(resources[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [startsAt, setStartsAt] = useState(`${date}T09:00`);
  const [endsAt, setEndsAt] = useState(`${date}T09:30`);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || !resourceId || !title.trim()) return;

    setError(null);
    setIsSubmitting(true);
    try {
      const result = await createAppointmentAction({
        patientId,
        resourceIds: [resourceId],
        title: title.trim(),
        notes: notes.trim() || undefined,
        startsAt,
        endsAt,
      });
      if ("error" in result) {
        // Surfaces the exclusion-constraint's own friendly message
        // ("Resource is already booked for this time") exactly the same
        // way as any other validation error — the modal stays open so the
        // coordinator can pick a different time/resource without
        // re-typing everything.
        setError(result.error);
        return;
      }
      router.refresh();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 px-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-card sm:p-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="m-0 text-lg font-extrabold text-navy-800">{t("newAppointment")}</h2>
          <button type="button" onClick={onClose} aria-label={t("cancelAction")} className="text-slate-400 transition hover:text-navy-800">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div>
            <label htmlFor="appointment-patient" className={FIELD_LABEL}>
              {t("patient")}
            </label>
            <select
              id="appointment-patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              disabled={isSubmitting}
              required
              className={`mt-1 ${FIELD_INPUT}`}
            >
              {patients.map((patient) => (
                <option key={patient.id} value={patient.id}>
                  {patient.firstName} {patient.lastName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="appointment-resource" className={FIELD_LABEL}>
              {t("resource")}
            </label>
            <select
              id="appointment-resource"
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
              disabled={isSubmitting}
              required
              className={`mt-1 ${FIELD_INPUT}`}
            >
              {resources.map((resource) => (
                <option key={resource.id} value={resource.id}>
                  {resource.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="appointment-title" className={FIELD_LABEL}>
              {t("titleLabel")}
            </label>
            <input
              id="appointment-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isSubmitting}
              required
              placeholder={t("titlePlaceholder")}
              className={`mt-1 ${FIELD_INPUT}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="appointment-starts" className={FIELD_LABEL}>
                {t("startTime")}
              </label>
              <input
                id="appointment-starts"
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                disabled={isSubmitting}
                required
                className={`mt-1 ${FIELD_INPUT}`}
              />
            </div>
            <div>
              <label htmlFor="appointment-ends" className={FIELD_LABEL}>
                {t("endTime")}
              </label>
              <input
                id="appointment-ends"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                disabled={isSubmitting}
                required
                className={`mt-1 ${FIELD_INPUT}`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="appointment-notes" className={FIELD_LABEL}>
              {t("notes")}
            </label>
            <textarea
              id="appointment-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isSubmitting}
              rows={2}
              className={`mt-1 resize-none ${FIELD_INPUT}`}
            />
          </div>

          {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-full border border-navy-800/20 px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("cancelAction")}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !patientId || !resourceId || !title.trim()}
              className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? t("booking") : t("bookAppointment")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
