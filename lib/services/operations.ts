import type { Operation, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { zonedDateTimeToUtc } from "@/lib/datetime";
import type { CreateOperationInput, OperationFlightInput, OperationTransferInput, UpdateOperationInput } from "@/lib/validation/operations-schema";

/* -------------------------------------------------------------------------
 * Phase 2 Task 17 — Operations. Per the Phase 2 executive decision
 * (plan-phase2.md §6.5/§7 item 3): visible to every clinic agent, not
 * scoped by ownership the way Leads/Tasks are — logistics coordination
 * isn't tied to who originally owned the lead. No `ListOperationsScope`
 * exists here at all, deliberately, unlike `lib/services/leads.ts`'s
 * `ListLeadsScope`/`lib/services/tasks.ts`'s `ListTasksScope`.
 * ---------------------------------------------------------------------- */

const OPERATION_LIST_INCLUDE = {
  patient: { select: { id: true, firstName: true, lastName: true } },
  hotel: { select: { name: true } },
  flights: { orderBy: { scheduledAt: "asc" } },
  transfers: { orderBy: { scheduledAt: "asc" } },
} as const;

export type OperationListRow = Prisma.OperationGetPayload<{ include: typeof OPERATION_LIST_INCLUDE }>;

export interface OperationFilters {
  status?: Operation["status"];
  /** Matches an operation with *some* flight or transfer leg scheduled in
   * this window — `Operation` itself has no single date column of its
   * own, only its child legs do (see plan-phase2.md §2.3's own reasoning
   * for the normalized shape). */
  dateRange?: { from?: Date; to?: Date };
}

export interface ListOperationsParams {
  page: number;
  perPage: number;
  filters?: OperationFilters;
}

export interface ListOperationsResult {
  rows: OperationListRow[];
  total: number;
}

export async function listOperations(clinicId: string, params: ListOperationsParams): Promise<ListOperationsResult> {
  const { page, perPage } = params;
  const filters = params.filters ?? {};

  const where: Prisma.OperationWhereInput = { clinicId, deletedAt: null };
  if (filters.status) where.status = filters.status;

  if (filters.dateRange?.from || filters.dateRange?.to) {
    const window: Prisma.DateTimeFilter = {
      ...(filters.dateRange.from ? { gte: filters.dateRange.from } : {}),
      ...(filters.dateRange.to ? { lte: filters.dateRange.to } : {}),
    };
    where.OR = [{ flights: { some: { scheduledAt: window } } }, { transfers: { some: { scheduledAt: window } } }];
  }

  const [rows, total] = await Promise.all([
    prisma.operation.findMany({
      where,
      include: OPERATION_LIST_INCLUDE,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.operation.count({ where }),
  ]);

  return { rows, total };
}

const OPERATION_DETAIL_INCLUDE = {
  patient: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
  treatmentPlan: { select: { id: true, title: true } },
  hotel: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  flights: { orderBy: { scheduledAt: "asc" } },
  transfers: { orderBy: { scheduledAt: "asc" } },
} as const;

export type OperationDetail = Prisma.OperationGetPayload<{ include: typeof OPERATION_DETAIL_INCLUDE }>;

export async function getOperationById(clinicId: string, id: string): Promise<OperationDetail | null> {
  const operation = await prisma.operation.findUnique({ where: { id }, include: OPERATION_DETAIL_INCLUDE });
  if (!operation || operation.clinicId !== clinicId || operation.deletedAt) return null;
  return operation;
}

/** For the "Schedule Trip" entry point (`/operations/new?patientId=`) —
 * just enough to show which patient the new trip is for, ownership-
 * checked the same fetch-then-compare way every other read in this app
 * is. Deliberately minimal (not the full `PatientConversionInput`-style
 * shape lib/services/leads.ts's Conversion Flow needs) — this page has no
 * form to pre-fill, just a name to display. */
export async function getPatientSummaryForOperation(clinicId: string, patientId: string): Promise<{ id: string; fullName: string } | null> {
  const patient = await prisma.patient.findFirst({
    where: { id: patientId, clinicId, deletedAt: null },
    select: { id: true, firstName: true, lastName: true },
  });
  return patient ? { id: patient.id, fullName: `${patient.firstName} ${patient.lastName}`.trim() } : null;
}

/**
 * Deletes any existing flight leg not present in `flights` (by id),
 * updates every submitted leg that already has an `id`, and creates every
 * one that doesn't — the "delete missing, update existing, create new"
 * sync Task 17 Step 2.3 asks for. An `id` that doesn't belong to this
 * *specific* operation (a stale id, a typo, or a hijack attempt against
 * another operation's leg) throws rather than silently updating the wrong
 * row — the same "never trust a client-sent id without checking it's
 * actually this row's" discipline every ownership check in this app
 * already applies.
 */
async function syncFlights(tx: Prisma.TransactionClient, operationId: string, flights: OperationFlightInput[]): Promise<void> {
  const existing = await tx.operationFlight.findMany({ where: { operationId }, select: { id: true } });
  const existingIds = new Set(existing.map((row) => row.id));
  const submittedIds = new Set(flights.filter((f): f is OperationFlightInput & { id: string } => Boolean(f.id)).map((f) => f.id));

  const idsToDelete = [...existingIds].filter((id) => !submittedIds.has(id));
  if (idsToDelete.length > 0) {
    await tx.operationFlight.deleteMany({ where: { id: { in: idsToDelete } } });
  }

  for (const flight of flights) {
    if (flight.id && !existingIds.has(flight.id)) {
      throw new Error("Flight leg not found");
    }

    const scheduledAt = zonedDateTimeToUtc(flight.scheduledAt, flight.airportTz);
    const data = {
      direction: flight.direction,
      flightNumber: flight.flightNumber,
      airline: flight.airline,
      scheduledAt,
      airportTz: flight.airportTz,
      airportCode: flight.airportCode,
    };

    if (flight.id) {
      await tx.operationFlight.update({ where: { id: flight.id }, data });
    } else {
      await tx.operationFlight.create({ data: { ...data, operationId } });
    }
  }
}

/** Same shape as `syncFlights` above, for `OperationTransfer`. */
async function syncTransfers(tx: Prisma.TransactionClient, operationId: string, transfers: OperationTransferInput[]): Promise<void> {
  const existing = await tx.operationTransfer.findMany({ where: { operationId }, select: { id: true } });
  const existingIds = new Set(existing.map((row) => row.id));
  const submittedIds = new Set(transfers.filter((t): t is OperationTransferInput & { id: string } => Boolean(t.id)).map((t) => t.id));

  const idsToDelete = [...existingIds].filter((id) => !submittedIds.has(id));
  if (idsToDelete.length > 0) {
    await tx.operationTransfer.deleteMany({ where: { id: { in: idsToDelete } } });
  }

  for (const transfer of transfers) {
    if (transfer.id && !existingIds.has(transfer.id)) {
      throw new Error("Transfer leg not found");
    }

    const scheduledAt = zonedDateTimeToUtc(transfer.scheduledAt, transfer.timezone);
    const data = {
      type: transfer.type,
      scheduledAt,
      timezone: transfer.timezone,
      driverName: transfer.driverName,
      driverPhone: transfer.driverPhone,
      vehicleDetail: transfer.vehicleDetail,
      notes: transfer.notes,
    };

    if (transfer.id) {
      await tx.operationTransfer.update({ where: { id: transfer.id }, data });
    } else {
      await tx.operationTransfer.create({ data: { ...data, operationId } });
    }
  }
}

/**
 * Creates or updates an Operation, plus its full set of flight/transfer
 * legs, in one transaction — discriminated by whether `input` carries an
 * `id` (update) or not (create), matching `createOperationSchema`/
 * `updateOperationSchema`'s own split. Every optional FK (`treatmentPlanId`,
 * `hotelId`, and — on create — `patientId`) is ownership-checked the usual
 * fetch-then-compare way before anything is written.
 */
export async function saveOperation(
  clinicId: string,
  actorId: string,
  input: CreateOperationInput | UpdateOperationInput,
): Promise<Operation> {
  return prisma.$transaction(async (tx) => {
    if (input.treatmentPlanId) {
      const plan = await tx.treatmentPlan.findUnique({ where: { id: input.treatmentPlanId }, select: { clinicId: true } });
      if (!plan || plan.clinicId !== clinicId) throw new Error("Treatment plan not found");
    }
    if (input.hotelId) {
      const hotel = await tx.hotel.findUnique({ where: { id: input.hotelId }, select: { clinicId: true } });
      if (!hotel || hotel.clinicId !== clinicId) throw new Error("Hotel not found");
    }

    let operationId: string;

    if ("id" in input) {
      const existing = await tx.operation.findUnique({ where: { id: input.id }, select: { clinicId: true, deletedAt: true } });
      if (!existing || existing.clinicId !== clinicId || existing.deletedAt) throw new Error("Operation not found");
      operationId = input.id;

      await tx.operation.update({
        where: { id: operationId },
        data: {
          status: input.status,
          treatmentPlanId: input.treatmentPlanId ?? null,
          hotelId: input.hotelId ?? null,
          roomType: input.roomType,
          notes: input.notes,
        },
      });
    } else {
      const patient = await tx.patient.findUnique({ where: { id: input.patientId }, select: { clinicId: true, deletedAt: true } });
      if (!patient || patient.clinicId !== clinicId || patient.deletedAt) throw new Error("Patient not found");

      const created = await tx.operation.create({
        data: {
          clinicId,
          patientId: input.patientId,
          treatmentPlanId: input.treatmentPlanId,
          hotelId: input.hotelId,
          roomType: input.roomType,
          notes: input.notes,
          createdById: actorId,
        },
      });
      operationId = created.id;
    }

    await syncFlights(tx, operationId, input.flights);
    await syncTransfers(tx, operationId, input.transfers);

    return tx.operation.findUniqueOrThrow({ where: { id: operationId } });
  });
}
