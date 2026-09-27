"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { getClinicTimezone as getClinicTimezoneService } from "@/app/actions/leads";
import { createOperationSchema, listOperationsSearchParamsSchema, updateOperationSchema } from "@/lib/validation/operations-schema";
import {
  getOperationById as getOperationByIdService,
  getPatientSummaryForOperation as getPatientSummaryForOperationService,
  getTodaysLegs as getTodaysLegsService,
  listOperations as listOperationsService,
  listOperationsForPatient as listOperationsForPatientService,
  saveOperation as saveOperationService,
  type OperationDetail,
  type OperationListRow,
  type TodayLeg,
} from "@/lib/services/operations";

/** ISO-string DTO for one flight/transfer leg — this codebase never
 * returns a raw `Date` from a Server Action. */
export interface OperationFlightDto {
  id: string;
  direction: string;
  flightNumber: string;
  airline: string | null;
  scheduledAt: string;
  actualAt: string | null;
  airportTz: string;
  airportCode: string;
}

export interface OperationTransferDto {
  id: string;
  type: string;
  scheduledAt: string;
  timezone: string;
  driverName: string | null;
  driverPhone: string | null;
  vehicleDetail: string | null;
  notes: string | null;
}

function toFlightDto(flight: OperationListRow["flights"][number]): OperationFlightDto {
  return {
    id: flight.id,
    direction: flight.direction,
    flightNumber: flight.flightNumber,
    airline: flight.airline,
    scheduledAt: flight.scheduledAt.toISOString(),
    actualAt: flight.actualAt ? flight.actualAt.toISOString() : null,
    airportTz: flight.airportTz,
    airportCode: flight.airportCode,
  };
}

function toTransferDto(transfer: OperationListRow["transfers"][number]): OperationTransferDto {
  return {
    id: transfer.id,
    type: transfer.type,
    scheduledAt: transfer.scheduledAt.toISOString(),
    timezone: transfer.timezone,
    driverName: transfer.driverName,
    driverPhone: transfer.driverPhone,
    vehicleDetail: transfer.vehicleDetail,
    notes: transfer.notes,
  };
}

/** ISO-string DTO for one Global Operations list row. */
export interface OperationListRowDto {
  id: string;
  status: string;
  patient: { id: string; fullName: string };
  hotelName: string | null;
  flights: OperationFlightDto[];
  transfers: OperationTransferDto[];
}

export interface ListOperationsResultDto {
  rows: OperationListRowDto[];
  total: number;
}

function toOperationListRowDto(row: OperationListRow): OperationListRowDto {
  return {
    id: row.id,
    status: row.status,
    patient: { id: row.patient.id, fullName: `${row.patient.firstName} ${row.patient.lastName}`.trim() },
    hotelName: row.hotel?.name ?? null,
    flights: row.flights.map(toFlightDto),
    transfers: row.transfers.map(toTransferDto),
  };
}

/**
 * The Global Operations list — per the Phase 2 executive decision, no
 * scope/ownership filter at all: every signed-in clinic member sees every
 * operation.
 */
export async function listOperations(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ListOperationsResultDto> {
  const sessionUser = await requireSessionUser();

  const flatParams = Object.fromEntries(
    Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const parsed = listOperationsSearchParamsSchema.parse(flatParams);

  const result = await listOperationsService(sessionUser.clinicId, {
    page: parsed.page,
    perPage: parsed.perPage,
    filters: { status: parsed.status, dateRange: { from: parsed.dateFrom, to: parsed.dateTo } },
  });

  return { rows: result.rows.map(toOperationListRowDto), total: result.total };
}

/** ISO-string DTO for the full Operation detail/edit view. */
export interface OperationDetailDto {
  id: string;
  status: string;
  notes: string | null;
  roomType: string | null;
  patient: { id: string; fullName: string; email: string | null; phone: string | null };
  treatmentPlan: { id: string; title: string } | null;
  hotel: { id: string; name: string } | null;
  createdBy: { id: string; name: string | null; email: string | null };
  createdAt: string;
  flights: OperationFlightDto[];
  transfers: OperationTransferDto[];
}

function toOperationDetailDto(operation: OperationDetail): OperationDetailDto {
  return {
    id: operation.id,
    status: operation.status,
    notes: operation.notes,
    roomType: operation.roomType,
    patient: {
      id: operation.patient.id,
      fullName: `${operation.patient.firstName} ${operation.patient.lastName}`.trim(),
      email: operation.patient.email,
      phone: operation.patient.phone,
    },
    treatmentPlan: operation.treatmentPlan ? { id: operation.treatmentPlan.id, title: operation.treatmentPlan.title } : null,
    hotel: operation.hotel ? { id: operation.hotel.id, name: operation.hotel.name } : null,
    createdBy: { id: operation.createdBy.id, name: operation.createdBy.name, email: operation.createdBy.email },
    createdAt: operation.createdAt.toISOString(),
    flights: operation.flights.map(toFlightDto),
    transfers: operation.transfers.map(toTransferDto),
  };
}

/** Ownership-gated the same way `getLeadById`/`getTreatmentPlanById` are —
 * `null` for an operation outside the caller's clinic, same shape a
 * genuinely missing id produces. */
export async function getOperationById(id: string): Promise<OperationDetailDto | null> {
  const sessionUser = await requireSessionUser();
  const operation = await getOperationByIdService(sessionUser.clinicId, id);
  return operation ? toOperationDetailDto(operation) : null;
}

/** Every trip for one patient (the lead page's travel tabs). */
export async function listOperationsForPatient(patientId: string): Promise<OperationDetailDto[]> {
  const sessionUser = await requireSessionUser();
  const operations = await listOperationsForPatientService(sessionUser.clinicId, patientId);
  return operations.map(toOperationDetailDto);
}

/** For `/operations/new?patientId=` — just enough to show which patient
 * this new trip is for. */
export async function getPatientSummaryForOperation(patientId: string): Promise<{ id: string; fullName: string } | null> {
  const sessionUser = await requireSessionUser();
  return getPatientSummaryForOperationService(sessionUser.clinicId, patientId);
}

export const createOperation = createSafeAction(createOperationSchema, requireSessionUser, async (input, user) => {
  const operation = await saveOperationService(user.clinicId, user.id, input);
  revalidatePath("/operations");
  return { id: operation.id };
});

export const updateOperation = createSafeAction(updateOperationSchema, requireSessionUser, async (input, user) => {
  const operation = await saveOperationService(user.clinicId, user.id, input);
  revalidatePath("/operations");
  revalidatePath(`/operations/${operation.id}`);
  return { id: operation.id };
});

/* -------------------------------------------------------------------------
 * Phase 2 Task 18 — the Operations "Today" board.
 * ---------------------------------------------------------------------- */

/** ISO-string DTO for one unified Today-board leg — same "never a raw
 * Date across a Server Action" discipline as every DTO above, just on
 * `TodayLeg`'s own discriminated-union shape. Deliberately not reusing
 * `OperationFlightDto`/`OperationTransferDto` (each is scoped to its own
 * kind and carries no `patient`/`hotelName`, which the board needs). */
export type TodayLegDto =
  | {
      kind: "flight";
      id: string;
      operationId: string;
      scheduledAt: string;
      timezone: string;
      patient: { id: string; fullName: string };
      hotelName: string | null;
      direction: string;
      flightNumber: string;
      airline: string | null;
      airportCode: string;
    }
  | {
      kind: "transfer";
      id: string;
      operationId: string;
      scheduledAt: string;
      timezone: string;
      patient: { id: string; fullName: string };
      hotelName: string | null;
      type: string;
      driverName: string | null;
      driverPhone: string | null;
      vehicleDetail: string | null;
    };

function toTodayLegDto(leg: TodayLeg): TodayLegDto {
  const base = { id: leg.id, operationId: leg.operationId, scheduledAt: leg.scheduledAt.toISOString(), timezone: leg.timezone };
  if (leg.kind === "flight") {
    return {
      ...base,
      kind: "flight",
      patient: leg.patient,
      hotelName: leg.hotelName,
      direction: leg.direction,
      flightNumber: leg.flightNumber,
      airline: leg.airline,
      airportCode: leg.airportCode,
    };
  }
  return {
    ...base,
    kind: "transfer",
    patient: leg.patient,
    hotelName: leg.hotelName,
    type: leg.type,
    driverName: leg.driverName,
    driverPhone: leg.driverPhone,
    vehicleDetail: leg.vehicleDetail,
  };
}

/**
 * Every flight/transfer leg scheduled today, in the clinic's own
 * timezone — see `getTodaysLegs` (lib/services/operations.ts) for the
 * boundary-math details. No scope/ownership filter, matching every other
 * Operations read: visible to any signed-in clinic member.
 */
export async function getTodaysLegs(): Promise<TodayLegDto[]> {
  const sessionUser = await requireSessionUser();
  const clinicTimezone = await getClinicTimezoneService();
  const legs = await getTodaysLegsService(sessionUser.clinicId, clinicTimezone);
  return legs.map(toTodayLegDto);
}
