import { z } from "zod";

/* -------------------------------------------------------------------------
 * Phase 2 Task 17 — Operations. Kept as its own file (not folded into
 * lib/validation/crm.ts) matching `treatment-schema.ts`'s own precedent:
 * three models, two of them nested arrays, is enough surface area to earn
 * a dedicated file.
 * ---------------------------------------------------------------------- */

const FLIGHT_DIRECTION_VALUES = ["ARRIVAL", "DEPARTURE", "CONNECTION"] as const;
const TRANSFER_TYPE_VALUES = ["AIRPORT_PICKUP", "AIRPORT_DROPOFF", "HOTEL_TO_CLINIC", "CLINIC_TO_HOTEL", "OTHER"] as const;
const OPERATION_STATUS_VALUES = ["SCHEDULED", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;

// Same empty-string-means-absent shape as `lib/validation/crm.ts`'s own
// `optionalSelectId`/`optionalTrimmedText` — redefined here rather than
// imported, matching that file's own "no cross-domain dependency for one
// small helper" precedent (see its `HEX_COLOR_PATTERN` comment).
const optionalSelectId = z
  .string()
  .optional()
  .transform((value) => (value ? value : undefined));

const optionalTrimmedText = () =>
  z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : undefined;
    });

// "YYYY-MM-DDTHH:mm" (seconds optional) — exactly what a plain
// `<input type="datetime-local">` submits. Kept as a validated *string*
// here, not transformed into a `Date`: turning a wall-clock reading into a
// real UTC instant needs its paired `airportTz`/`timezone` field too (see
// `ianaTimezoneSchema` below), which a single-field transform can't see —
// that conversion (`zonedDateTimeToUtc`, lib/datetime.ts) happens in
// lib/services/operations.ts, right before the Prisma write.
const wallClockDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, "Enter a valid date and time");

function isValidIanaTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

// *** CRITICAL (Task 17 Step 1.2): every flight/transfer leg's own IANA
// zone, strictly required — never a timezone-less datetime here, and
// never a silent fallback to the clinic's own timezone (plan-phase2.md
// §6.1's whole point). Validated against the JS runtime's actual IANA
// timezone database via `Intl`, not just "is this a non-empty string" — a
// typo'd zone name fails loudly here rather than silently producing a
// wrong UTC instant that only surfaces later. ***
const ianaTimezoneSchema = z.string().min(1, "Timezone is required").refine(isValidIanaTimezone, "Enter a valid IANA timezone");

/* -------------------------------------------------------------------------
 * Flight / Transfer leg items — one array entry each. `id` is present when
 * editing an existing leg, absent for a newly added one; `saveOperation`
 * (lib/services/operations.ts) uses its presence/absence to decide
 * update-vs-create, and diffs the submitted set against what already
 * exists to delete anything left out — the standard "delete missing,
 * update existing, create new" sync for a nested array (Task 17 Step 2.3).
 * ---------------------------------------------------------------------- */

export const operationFlightSchema = z.object({
  id: z.string().min(1).optional(),
  direction: z.enum(FLIGHT_DIRECTION_VALUES),
  flightNumber: z.string().trim().min(1, "Flight number is required"),
  airline: optionalTrimmedText(),
  scheduledAt: wallClockDateTimeSchema,
  airportTz: ianaTimezoneSchema,
  airportCode: z
    .string()
    .trim()
    .min(1, "Airport code is required")
    .transform((value) => value.toUpperCase()),
});

export const operationTransferSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.enum(TRANSFER_TYPE_VALUES),
  scheduledAt: wallClockDateTimeSchema,
  timezone: ianaTimezoneSchema,
  driverName: optionalTrimmedText(),
  driverPhone: optionalTrimmedText(),
  vehicleDetail: optionalTrimmedText(),
  notes: optionalTrimmedText(),
});

export type OperationFlightInput = z.infer<typeof operationFlightSchema>;
export type OperationTransferInput = z.infer<typeof operationTransferSchema>;

/* -------------------------------------------------------------------------
 * Operation itself — create (fixed `patientId`, no `status` choice: every
 * new trip starts `SCHEDULED`, matching the column's own Prisma default)
 * vs update (`patientId` immutable once set, so it's absent here; `status`
 * becomes a real, required field once the trip is being managed).
 * ---------------------------------------------------------------------- */

export const createOperationSchema = z.object({
  patientId: z.string().min(1, "Patient is required"),
  treatmentPlanId: optionalSelectId,
  hotelId: optionalSelectId,
  roomType: optionalTrimmedText(),
  notes: optionalTrimmedText(),
  flights: z.array(operationFlightSchema).default([]),
  transfers: z.array(operationTransferSchema).default([]),
});

export type CreateOperationInput = z.infer<typeof createOperationSchema>;
/** Raw form-input shape (see `CreateLeadFormInput`'s own note on why this
 * split exists) — `CreateOperationForm.tsx` is RHF-bound the same
 * triple-generic way `LeadCreateForm.tsx` is. */
export type CreateOperationFormInput = z.input<typeof createOperationSchema>;

export const updateOperationSchema = z.object({
  id: z.string().min(1),
  status: z.enum(OPERATION_STATUS_VALUES),
  treatmentPlanId: optionalSelectId,
  hotelId: optionalSelectId,
  roomType: optionalTrimmedText(),
  notes: optionalTrimmedText(),
  flights: z.array(operationFlightSchema).default([]),
  transfers: z.array(operationTransferSchema).default([]),
});

export type UpdateOperationInput = z.infer<typeof updateOperationSchema>;
export type UpdateOperationFormInput = z.input<typeof updateOperationSchema>;

/* -------------------------------------------------------------------------
 * Global Operations list search params. Not RHF-bound, so `z.preprocess`
 * is safe to use freely — same reasoning as `listLeadsSearchParamsSchema`/
 * `listTasksSearchParamsSchema` (lib/validation/crm.ts) give their own.
 * No `agentId`/scope param at all: per the Phase 2 executive decision,
 * Operations are visible to every agent — there is no ownership axis to
 * filter by here.
 * ---------------------------------------------------------------------- */

const emptyStringToUndefined = (value: unknown) => (value === "" ? undefined : value);
const optionalSearchDate = () => z.preprocess(emptyStringToUndefined, z.coerce.date().optional());

export const listOperationsSearchParamsSchema = z.object({
  page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()).default(1),
  perPage: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().max(100).optional()).default(20),
  status: z.preprocess(emptyStringToUndefined, z.enum(OPERATION_STATUS_VALUES).optional()),
  dateFrom: optionalSearchDate(),
  dateTo: optionalSearchDate(),
});

export type ListOperationsSearchParams = z.infer<typeof listOperationsSearchParamsSchema>;
