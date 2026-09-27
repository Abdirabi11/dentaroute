import type { Operation, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getClinicTodayBoundaries, zonedDateTimeToUtc } from "@/lib/datetime";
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

/** Every trip for one patient, newest first — the lead page's Surgery
 * Plan / Flight Info / Transfer Info tabs all read from this. */
export function listOperationsForPatient(clinicId: string, patientId: string): Promise<OperationDetail[]> {
  return prisma.operation.findMany({
    where: { clinicId, patientId, deletedAt: null },
    include: OPERATION_DETAIL_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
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

/* -------------------------------------------------------------------------
 * Phase 2 Task 18 — the Operations "Today" board.
 * ---------------------------------------------------------------------- */

const LEG_OPERATION_SELECT = {
  patient: { select: { id: true, firstName: true, lastName: true } },
  hotel: { select: { name: true } },
} as const;

/** A flight and a transfer leg share nothing in Prisma's own generated
 * types (different models entirely) — this is the unified shape
 * `getTodaysLegs` maps both into, discriminated by `kind`, so the Today
 * board can render one chronological list without a caller needing to
 * know which underlying table a given entry came from. */
export type TodayLeg =
  | {
      kind: "flight";
      id: string;
      operationId: string;
      scheduledAt: Date;
      /** Always the leg's *own* zone (`airportTz` for a flight, `timezone`
       * for a transfer) — never the clinic's. Named uniformly `timezone`
       * on this unified type so a caller can format either kind of leg
       * the same way without a kind-specific field name to branch on. */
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
      scheduledAt: Date;
      timezone: string;
      patient: { id: string; fullName: string };
      hotelName: string | null;
      type: string;
      driverName: string | null;
      driverPhone: string | null;
      vehicleDetail: string | null;
    };

/**
 * Every flight/transfer leg scheduled *today, in the clinic's own
 * timezone* — the day-to-day airport-coordination board, distinct from
 * `/operations`'s own management list (Task 17's list is about managing
 * every trip; this is about "what's happening today"). Day boundaries
 * come from `getClinicTodayBoundaries` (lib/datetime.ts, built and
 * verified in Task 16) — reused as-is, not re-derived, so this board and
 * the Needs Attention dashboard's `tasksDueToday` bucket always agree on
 * what "today" means for this clinic.
 *
 * `scheduledAt` itself is compared as a plain UTC instant (both boundaries
 * and the stored column are real UTC `DateTime`s) — the leg's own
 * `airportTz`/`timezone` only matters for *display*, never for deciding
 * whether it falls in today's window. A flight at 23:30 Istanbul time and
 * one at 01:00 the next Istanbul calendar day are already correctly UTC
 * instants roughly 1.5 hours apart; comparing them against the *clinic's*
 * today-boundary (which could be a completely different zone than
 * Istanbul) is exactly the point — a flight landing late tonight in
 * Istanbul is still "today" for an Istanbul-timezone clinic, and a flight
 * an hour and a half later is correctly "tomorrow".
 */
export async function getTodaysLegs(clinicId: string, timezone: string): Promise<TodayLeg[]> {
  const { start, end } = getClinicTodayBoundaries(timezone);

  const operationFilter: Prisma.OperationWhereInput = { clinicId, deletedAt: null };

  const [flights, transfers] = await Promise.all([
    prisma.operationFlight.findMany({
      where: { scheduledAt: { gte: start, lt: end }, operation: operationFilter },
      include: { operation: { select: LEG_OPERATION_SELECT } },
    }),
    prisma.operationTransfer.findMany({
      where: { scheduledAt: { gte: start, lt: end }, operation: operationFilter },
      include: { operation: { select: LEG_OPERATION_SELECT } },
    }),
  ]);

  const flightLegs: TodayLeg[] = flights.map((flight) => ({
    kind: "flight",
    id: flight.id,
    operationId: flight.operationId,
    scheduledAt: flight.scheduledAt,
    timezone: flight.airportTz,
    patient: { id: flight.operation.patient.id, fullName: `${flight.operation.patient.firstName} ${flight.operation.patient.lastName}`.trim() },
    hotelName: flight.operation.hotel?.name ?? null,
    direction: flight.direction,
    flightNumber: flight.flightNumber,
    airline: flight.airline,
    airportCode: flight.airportCode,
  }));

  const transferLegs: TodayLeg[] = transfers.map((transfer) => ({
    kind: "transfer",
    id: transfer.id,
    operationId: transfer.operationId,
    scheduledAt: transfer.scheduledAt,
    timezone: transfer.timezone,
    patient: {
      id: transfer.operation.patient.id,
      fullName: `${transfer.operation.patient.firstName} ${transfer.operation.patient.lastName}`.trim(),
    },
    hotelName: transfer.operation.hotel?.name ?? null,
    type: transfer.type,
    driverName: transfer.driverName,
    driverPhone: transfer.driverPhone,
    vehicleDetail: transfer.vehicleDetail,
  }));

  return [...flightLegs, ...transferLegs].sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
}
