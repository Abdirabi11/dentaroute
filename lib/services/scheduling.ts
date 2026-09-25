import type { Appointment, AppointmentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.3 — Appointment Scheduling (plan-phase4.md §4.3). Double-booking
 * is prevented at the database level (a Postgres exclusion constraint on
 * `appointment_resources`, applied via prisma/sql/add_scheduling_exclusion_constraint.sql
 * — see that file's own note on why `prisma migrate dev` isn't used in this
 * project), not by a check-then-insert race in application code. This
 * service's job is everything the database constraint *can't* do on its
 * own: clinic-scoping, ownership validation, and turning the raw
 * constraint-violation error into something a caller can show a human.
 * ---------------------------------------------------------------------- */

const HOUR_MS = 60 * 60 * 1000;
const REMINDER_OFFSET_HOURS = [48, 24, 2] as const;

export interface CreateAppointmentInput {
  patientId: string;
  planId?: string;
  visitId?: string;
  hospitalId?: string;
  title: string;
  notes?: string;
  startsAt: Date;
  endsAt: Date;
  /** At least one — the resource(s) this appointment occupies (e.g. a
   * doctor AND a chair at once). Each is checked against the exclusion
   * constraint independently; a conflict on any one of them fails the
   * whole booking (see this function's own transaction). */
  resourceIds: string[];
}

/**
 * Discovered empirically (see this task's own investigation, not assumed
 * from the spec's "usually P2010" guess): a raw Postgres exclusion
 * constraint violation surfaces from Prisma as a `PrismaClientUnknownRequestError`
 * with no structured `.code`/`.meta` at all — Prisma has no specific
 * "known error" mapping for SQLSTATE `23P01` the way it does for a unique
 * constraint (`P2002`). The only place the failure reason lives is the raw
 * message string, so that's what this matches on: the SQLSTATE code first
 * (stable across a constraint rename), the constraint's own name as a
 * secondary signal.
 */
function isSchedulingConflict(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.message.includes("23P01") || err.message.includes("overlapping_resource");
}

/**
 * Creates an `Appointment` plus its `AppointmentResource` join rows in one
 * transaction, copying `startsAt`/`endsAt` onto each join row exactly as
 * the parent `Appointment` has them — the exclusion constraint has nothing
 * to range over without its own copy (see `model AppointmentResource`'s
 * own schema comment). A conflict on *any* requested resource fails the
 * whole booking: the transaction aborts, so neither the `Appointment` row
 * nor any of its `AppointmentResource` rows persist — never a half-booked
 * appointment holding only the resources that happened not to collide.
 */
export async function createAppointment(clinicId: string, actorId: string, input: CreateAppointmentInput): Promise<Appointment> {
  if (input.resourceIds.length === 0) throw new Error("An appointment needs at least one resource");
  if (input.startsAt >= input.endsAt) throw new Error("End time must be after start time");

  try {
    return await prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findUnique({ where: { id: input.patientId }, select: { clinicId: true, deletedAt: true } });
      if (!patient || patient.clinicId !== clinicId || patient.deletedAt) throw new Error("Patient not found");

      const resources = await tx.resource.findMany({
        where: { id: { in: input.resourceIds }, clinicId, isActive: true },
        select: { id: true },
      });
      if (resources.length !== input.resourceIds.length) throw new Error("One or more resources could not be found");

      if (input.planId) {
        const plan = await tx.treatmentPlan.findUnique({ where: { id: input.planId }, select: { clinicId: true, patientId: true, deletedAt: true } });
        if (!plan || plan.clinicId !== clinicId || plan.patientId !== input.patientId || plan.deletedAt) {
          throw new Error("Treatment plan not found");
        }
      }

      if (input.visitId) {
        const visit = await tx.treatmentVisit.findUnique({ where: { id: input.visitId }, select: { treatmentPlanId: true } });
        if (!visit || (input.planId && visit.treatmentPlanId !== input.planId)) {
          throw new Error("Treatment visit not found");
        }
      }

      if (input.hospitalId) {
        const hospital = await tx.hospital.findUnique({ where: { id: input.hospitalId }, select: { clinicId: true } });
        if (!hospital || hospital.clinicId !== clinicId) throw new Error("Hospital not found");
      }

      const appointment = await tx.appointment.create({
        data: {
          clinicId,
          patientId: input.patientId,
          planId: input.planId,
          visitId: input.visitId,
          hospitalId: input.hospitalId,
          title: input.title,
          notes: input.notes,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          createdById: actorId,
        },
      });

      // One `create` per resource, not `createMany` — `createMany` on this
      // driver doesn't surface a per-row failure distinctly from any other
      // batch error, and a scheduling conflict is exactly the one failure
      // mode this function needs to recognize precisely (see
      // `isSchedulingConflict`'s own note on how little structure that
      // error actually carries already).
      for (const resourceId of input.resourceIds) {
        await tx.appointmentResource.create({
          data: { appointmentId: appointment.id, resourceId, startsAt: appointment.startsAt, endsAt: appointment.endsAt },
        });
      }

      // Task 4.3d — the reminder skeleton, per plan-phase4.md §4.3's own
      // "48h, 24h and 2h" rule. Created unconditionally, even when a
      // `scheduledFor` lands in the past (an appointment booked with only
      // an hour's notice gets a 48h/24h reminder row whose time has
      // already passed) — the cron job (app/api/cron/reminders/route.ts)
      // would pick such a row up and "send" it on its very next run, which
      // is the honest outcome of booking that late, not a bug this
      // function should silently paper over by skipping rows.
      // `channel: "whatsapp"` is this app's own current default (Wazzup is
      // the only outbound channel this app integrates with today) — not
      // yet a real per-patient/per-clinic preference, since the
      // Notification Router (plan-phase4.md §4.4) doesn't exist yet.
      for (const offsetHours of REMINDER_OFFSET_HOURS) {
        await tx.appointmentReminder.create({
          data: {
            appointmentId: appointment.id,
            offsetHours,
            channel: "whatsapp",
            scheduledFor: new Date(appointment.startsAt.getTime() - offsetHours * HOUR_MS),
          },
        });
      }

      return appointment;
    });
  } catch (err) {
    if (isSchedulingConflict(err)) {
      throw new Error("Resource is already booked for this time");
    }
    throw err;
  }
}

/* -------------------------------------------------------------------------
 * Task 4.3b/4.3c — the board's own reads and the remaining writes
 * (`updateAppointmentStatus`, `deleteAppointment`).
 * ---------------------------------------------------------------------- */

const APPOINTMENT_LIST_SELECT = {
  id: true,
  title: true,
  notes: true,
  startsAt: true,
  endsAt: true,
  status: true,
  cancelledReason: true,
  patient: { select: { id: true, firstName: true, lastName: true } },
  resources: { select: { resourceId: true } },
} as const;

export type AppointmentListRow = Prisma.AppointmentGetPayload<{ select: typeof APPOINTMENT_LIST_SELECT }>;

/** Every appointment starting in `[range.start, range.end)` — the board's
 * own day view passes one clinic-local calendar day's worth of UTC
 * boundaries (`getClinicDayBoundaries`, lib/datetime.ts), but this
 * function itself takes plain UTC instants and knows nothing about
 * timezones — same separation of concerns `listOperations`
 * (lib/services/operations.ts) already keeps between boundary math and
 * the query itself. */
export function listAppointments(clinicId: string, range: { start: Date; end: Date }): Promise<AppointmentListRow[]> {
  return prisma.appointment.findMany({
    where: { clinicId, startsAt: { gte: range.start, lt: range.end } },
    select: APPOINTMENT_LIST_SELECT,
    orderBy: { startsAt: "asc" },
  });
}

export type ResourceRow = Prisma.ResourceGetPayload<{ select: { id: true; kind: true; name: true; capacity: true } }>;

export function listResources(clinicId: string): Promise<ResourceRow[]> {
  return prisma.resource.findMany({
    where: { clinicId, isActive: true },
    select: { id: true, kind: true, name: true, capacity: true },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
  });
}

/**
 * Cancelling frees the booked time: the appointment's `AppointmentResource`
 * rows are deleted in the same transaction as the status change, which
 * lifts the exclusion constraint so another patient can book that chair/
 * doctor for the slot. The `Appointment` row itself stays, as the visible
 * record that the slot was booked and called off.
 *
 * That makes `CANCELLED` final: a cancelled appointment no longer holds
 * any resource (and the slot may already be re-booked), so reinstating it
 * would create a booking that blocks nothing — it's refused, and the slot
 * must be booked again through `createAppointment`, which re-checks it.
 *
 * `cancelledReason` is only ever written alongside the transition into
 * `CANCELLED`, and `null` for every other status.
 */
export async function updateAppointmentStatus(
  clinicId: string,
  appointmentId: string,
  status: AppointmentStatus,
  cancelledReason?: string,
): Promise<Appointment> {
  return prisma.$transaction(async (tx) => {
    const appointment = await tx.appointment.findUnique({ where: { id: appointmentId }, select: { clinicId: true, status: true } });
    if (!appointment || appointment.clinicId !== clinicId) throw new Error("Appointment not found");
    if (appointment.status === "CANCELLED" && status !== "CANCELLED") {
      throw new Error("A cancelled appointment can't be reinstated — book a new appointment instead");
    }

    if (status === "CANCELLED") {
      await tx.appointmentResource.deleteMany({ where: { appointmentId } });
    }

    return tx.appointment.update({
      where: { id: appointmentId },
      data: { status, cancelledReason: status === "CANCELLED" ? (cancelledReason ?? null) : null },
    });
  });
}

/**
 * A real `DELETE`, not a status transition — distinct from `CANCELLED`
 * (which stays a visible, business-meaningful record on the board: the
 * slot was booked and then called off). This is for a booking that should
 * never have existed at all (wrong patient, a duplicate entry) — cascades
 * to its `AppointmentResource` rows, which is also what frees the
 * resource/time slot back up for the exclusion constraint to allow again.
 */
export async function deleteAppointment(clinicId: string, appointmentId: string): Promise<void> {
  const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId }, select: { clinicId: true } });
  if (!appointment || appointment.clinicId !== clinicId) throw new Error("Appointment not found");

  await prisma.appointment.delete({ where: { id: appointmentId } });
}
