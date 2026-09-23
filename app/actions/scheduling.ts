"use server";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { zonedDateTimeToUtc, getClinicDayBoundaries } from "@/lib/datetime";
import {
  createAppointment as createAppointmentService,
  listAppointments as listAppointmentsService,
  listResources as listResourcesService,
  updateAppointmentStatus as updateAppointmentStatusService,
  deleteAppointment as deleteAppointmentService,
  type AppointmentListRow,
  type ResourceRow,
} from "@/lib/services/scheduling";

/* -------------------------------------------------------------------------
 * Task 4.3b/4.3c — Appointment Scheduling Server Actions. `requireSessionUser`
 * throughout, not `requireAdminUser` — coordinators (AGENT role) are the
 * ones who actually book these day to day, same reasoning
 * `sendOutboundMessage`/`presignMediaUpload` already give for other
 * clinic-wide, day-to-day CRM actions. Reads (`listAppointments`,
 * `listResources`) are plain functions, mutations are `createSafeAction`-
 * wrapped — same split every other actions file in this app already keeps
 * (e.g. app/actions/media.ts's own `listPatientMedia` vs.
 * `savePatientMediaRecord`).
 * ---------------------------------------------------------------------- */

export interface AppointmentDto {
  id: string;
  title: string;
  notes: string | null;
  startsAt: string;
  endsAt: string;
  status: string;
  cancelledReason: string | null;
  patient: { id: string; firstName: string; lastName: string };
  resourceIds: string[];
}

function toAppointmentDto(row: AppointmentListRow): AppointmentDto {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status,
    cancelledReason: row.cancelledReason,
    patient: row.patient,
    resourceIds: row.resources.map((resource) => resource.resourceId),
  };
}

const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");

/** Every appointment on `date` (a plain `YYYY-MM-DD`, matching a native
 * `<input type="date">`'s own value), resolved into the clinic's own
 * calendar day — see `getClinicDayBoundaries`'s own note on why "today" for
 * a clinic isn't the same instant window as UTC midnight-to-midnight. */
export async function listAppointments(date: string): Promise<AppointmentDto[]> {
  const sessionUser = await requireSessionUser();
  const parsedDate = dateOnlySchema.parse(date);

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: sessionUser.clinicId }, select: { timezone: true } });
  const range = getClinicDayBoundaries(clinic.timezone, parsedDate);

  const rows = await listAppointmentsService(sessionUser.clinicId, range);
  return rows.map(toAppointmentDto);
}

export interface ResourceDto {
  id: string;
  kind: string;
  name: string;
  capacity: number;
}

function toResourceDto(row: ResourceRow): ResourceDto {
  return { id: row.id, kind: row.kind, name: row.name, capacity: row.capacity };
}

export async function listResources(): Promise<ResourceDto[]> {
  const sessionUser = await requireSessionUser();
  const rows = await listResourcesService(sessionUser.clinicId);
  return rows.map(toResourceDto);
}

// A native `<input type="datetime-local">`'s own value format
// ("YYYY-MM-DDTHH:mm") — interpreted in the *clinic's* own timezone (where
// the appointment physically happens), never the booking agent's own
// browser timezone. See `zonedDateTimeToUtc`'s (lib/datetime.ts) own note —
// same convention `OperationFlight.scheduledAt` already established for
// "a wall-clock value means something in a specific place's zone, not the
// viewer's."
const wallClockDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Invalid date/time");

const createAppointmentSchema = z.object({
  patientId: z.string().min(1),
  resourceIds: z.array(z.string().min(1)).min(1, "Select at least one resource"),
  title: z.string().trim().min(1, "Title is required").max(200),
  notes: z.string().trim().max(2000).optional(),
  startsAt: wallClockDateTimeSchema,
  endsAt: wallClockDateTimeSchema,
});

export const createAppointmentAction = createSafeAction(createAppointmentSchema, requireSessionUser, async (input, user) => {
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: user.clinicId }, select: { timezone: true } });

  const appointment = await createAppointmentService(user.clinicId, user.id, {
    patientId: input.patientId,
    resourceIds: input.resourceIds,
    title: input.title,
    notes: input.notes,
    startsAt: zonedDateTimeToUtc(input.startsAt, clinic.timezone),
    endsAt: zonedDateTimeToUtc(input.endsAt, clinic.timezone),
  });

  return { id: appointment.id };
});

const APPOINTMENT_STATUS_VALUES = ["SCHEDULED", "CONFIRMED", "ARRIVED", "IN_PROGRESS", "COMPLETED", "NO_SHOW", "CANCELLED"] as const;

const updateAppointmentStatusSchema = z.object({
  appointmentId: z.string().min(1),
  status: z.enum(APPOINTMENT_STATUS_VALUES),
  cancelledReason: z.string().trim().max(500).optional(),
});

export const updateAppointmentStatus = createSafeAction(
  updateAppointmentStatusSchema,
  requireSessionUser,
  async ({ appointmentId, status, cancelledReason }, user) => {
    const appointment = await updateAppointmentStatusService(user.clinicId, appointmentId, status, cancelledReason);
    return { id: appointment.id, status: appointment.status };
  },
);

const deleteAppointmentSchema = z.object({ appointmentId: z.string().min(1) });

export const deleteAppointment = createSafeAction(deleteAppointmentSchema, requireSessionUser, async ({ appointmentId }, user) => {
  await deleteAppointmentService(user.clinicId, appointmentId);
  return { id: appointmentId };
});
