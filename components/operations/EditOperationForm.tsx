"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { updateOperation, type OperationDetailDto } from "@/app/actions/operations";
import {
  updateOperationSchema,
  type UpdateOperationFormInput,
  type UpdateOperationInput,
} from "@/lib/validation/operations-schema";
import { getIanaTimezones } from "@/lib/timezones";
import { utcToZonedDateTimeInputValue } from "@/lib/datetime";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";
const BUTTON_PRIMARY =
  "w-fit rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const BUTTON_GHOST =
  "w-fit rounded-full border border-navy-800/20 px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50";
const BUTTON_REMOVE =
  "shrink-0 rounded-full border border-red-200 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.08em] text-red-500 transition hover:border-red-300 hover:bg-red-50";

const STATUS_OPTIONS = [
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "CONFIRMED", label: "Confirmed" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const FLIGHT_DIRECTION_OPTIONS = [
  { value: "ARRIVAL", label: "Arrival" },
  { value: "DEPARTURE", label: "Departure" },
  { value: "CONNECTION", label: "Connection" },
];

const TRANSFER_TYPE_OPTIONS = [
  { value: "AIRPORT_PICKUP", label: "Airport Pickup" },
  { value: "AIRPORT_DROPOFF", label: "Airport Dropoff" },
  { value: "HOTEL_TO_CLINIC", label: "Hotel → Clinic" },
  { value: "CLINIC_TO_HOTEL", label: "Clinic → Hotel" },
  { value: "OTHER", label: "Other" },
];

interface Option {
  id: string;
  label: string;
}

interface EditOperationFormProps {
  operation: OperationDetailDto;
  hotels: Option[];
}

/**
 * Same `keyName` rename as `CreateOperationForm.tsx` — see that
 * component's own note on why react-hook-form's default auto-injected
 * array-item `id` can't be left colliding with `operationFlightSchema`/
 * `operationTransferSchema`'s own `id` (the DB row id `saveOperation`
 * actually needs). Here it matters even more: every *existing* leg's
 * default value legitimately carries a real `id`, and a collision would
 * silently replace it with react-hook-form's own generated key instead —
 * `saveOperation` would then fail to find that "existing" leg and throw.
 *
 * Each existing leg's `scheduledAt` is pre-filled via
 * `utcToZonedDateTimeInputValue` (lib/datetime.ts), rendering the saved
 * UTC instant back in *that leg's own* `airportTz`/`timezone` — never the
 * editing agent's own browser zone, which would silently show the wrong
 * wall-clock time for a leg scheduled in a different zone than whoever
 * happens to be editing it today.
 */
export function EditOperationForm({ operation, hotels }: EditOperationFormProps) {
  const router = useRouter();
  const [timezones] = useState(getIanaTimezones);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UpdateOperationFormInput, unknown, UpdateOperationInput>({
    resolver: zodResolver(updateOperationSchema),
    defaultValues: {
      id: operation.id,
      status: operation.status as UpdateOperationFormInput["status"],
      treatmentPlanId: operation.treatmentPlan?.id ?? "",
      hotelId: operation.hotel?.id ?? "",
      roomType: operation.roomType ?? "",
      notes: operation.notes ?? "",
      flights: operation.flights.map((flight) => ({
        id: flight.id,
        direction: flight.direction as NonNullable<UpdateOperationFormInput["flights"]>[number]["direction"],
        flightNumber: flight.flightNumber,
        airline: flight.airline ?? "",
        scheduledAt: utcToZonedDateTimeInputValue(new Date(flight.scheduledAt), flight.airportTz),
        airportTz: flight.airportTz,
        airportCode: flight.airportCode,
      })),
      transfers: operation.transfers.map((transfer) => ({
        id: transfer.id,
        type: transfer.type as NonNullable<UpdateOperationFormInput["transfers"]>[number]["type"],
        scheduledAt: utcToZonedDateTimeInputValue(new Date(transfer.scheduledAt), transfer.timezone),
        timezone: transfer.timezone,
        driverName: transfer.driverName ?? "",
        driverPhone: transfer.driverPhone ?? "",
        vehicleDetail: transfer.vehicleDetail ?? "",
        notes: transfer.notes ?? "",
      })),
    },
  });

  const flightArray = useFieldArray({ control, name: "flights", keyName: "fieldArrayKey" });
  const transferArray = useFieldArray({ control, name: "transfers", keyName: "fieldArrayKey" });

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    void (async () => {
      const result = await updateOperation(values);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      router.refresh();
    })();
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <input type="hidden" {...register("id")} />

      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
        <span className={FIELD_LABEL}>Trip Details</span>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className={FIELD_LABEL}>Status</label>
            <select disabled={isSubmitting} className={FIELD_INPUT} {...register("status")}>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={FIELD_LABEL}>Hotel</label>
            <select disabled={isSubmitting} className={FIELD_INPUT} {...register("hotelId")}>
              <option value="">Not specified</option>
              {hotels.map((hotel) => (
                <option key={hotel.id} value={hotel.id}>
                  {hotel.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={FIELD_LABEL}>Room Type</label>
            <input disabled={isSubmitting} className={FIELD_INPUT} {...register("roomType")} />
          </div>
        </div>
        <div>
          <label className={FIELD_LABEL}>Notes</label>
          <textarea rows={3} disabled={isSubmitting} className={FIELD_INPUT} {...register("notes")} />
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
        <div className="flex items-center justify-between">
          <span className={FIELD_LABEL}>Flight Legs</span>
          <button
            type="button"
            onClick={() =>
              flightArray.append({
                direction: "ARRIVAL",
                flightNumber: "",
                airline: "",
                scheduledAt: "",
                airportTz: "",
                airportCode: "",
              })
            }
            className={BUTTON_GHOST}
          >
            + Add Flight
          </button>
        </div>

        {flightArray.fields.length === 0 ? <p className="text-sm text-slate-400">No flights added yet.</p> : null}

        {flightArray.fields.map((field, index) => (
          <div key={field.fieldArrayKey} className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-3">
            <div>
              <label className={FIELD_LABEL}>Direction</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.direction`)}>
                {FLIGHT_DIRECTION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={FIELD_LABEL}>Flight Number</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.flightNumber`)} />
              {errors.flights?.[index]?.flightNumber ? <p className={FIELD_ERROR}>{errors.flights[index]?.flightNumber?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>Airline</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.airline`)} />
            </div>
            <div>
              <label className={FIELD_LABEL}>Scheduled (local airport time)</label>
              <input type="datetime-local" disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.scheduledAt`)} />
              {errors.flights?.[index]?.scheduledAt ? <p className={FIELD_ERROR}>{errors.flights[index]?.scheduledAt?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>Airport Timezone</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.airportTz`)}>
                <option value="">Select a timezone…</option>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {errors.flights?.[index]?.airportTz ? <p className={FIELD_ERROR}>{errors.flights[index]?.airportTz?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>Airport Code</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.airportCode`)} />
              {errors.flights?.[index]?.airportCode ? <p className={FIELD_ERROR}>{errors.flights[index]?.airportCode?.message}</p> : null}
            </div>
            <div className="flex items-end sm:col-span-3">
              <button type="button" onClick={() => flightArray.remove(index)} disabled={isSubmitting} className={BUTTON_REMOVE}>
                Remove Flight
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
        <div className="flex items-center justify-between">
          <span className={FIELD_LABEL}>Transfer Legs</span>
          <button
            type="button"
            onClick={() =>
              transferArray.append({
                type: "AIRPORT_PICKUP",
                scheduledAt: "",
                timezone: "",
                driverName: "",
                driverPhone: "",
                vehicleDetail: "",
                notes: "",
              })
            }
            className={BUTTON_GHOST}
          >
            + Add Transfer
          </button>
        </div>

        {transferArray.fields.length === 0 ? <p className="text-sm text-slate-400">No transfers added yet.</p> : null}

        {transferArray.fields.map((field, index) => (
          <div key={field.fieldArrayKey} className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-3">
            <div>
              <label className={FIELD_LABEL}>Type</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.type`)}>
                {TRANSFER_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={FIELD_LABEL}>Scheduled (local time)</label>
              <input type="datetime-local" disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.scheduledAt`)} />
              {errors.transfers?.[index]?.scheduledAt ? <p className={FIELD_ERROR}>{errors.transfers[index]?.scheduledAt?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>Timezone</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.timezone`)}>
                <option value="">Select a timezone…</option>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {errors.transfers?.[index]?.timezone ? <p className={FIELD_ERROR}>{errors.transfers[index]?.timezone?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>Driver Name</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.driverName`)} />
            </div>
            <div>
              <label className={FIELD_LABEL}>Driver Phone</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.driverPhone`)} />
            </div>
            <div>
              <label className={FIELD_LABEL}>Vehicle</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.vehicleDetail`)} />
            </div>
            <div className="sm:col-span-2">
              <label className={FIELD_LABEL}>Notes</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.notes`)} />
            </div>
            <div className="flex items-end">
              <button type="button" onClick={() => transferArray.remove(index)} disabled={isSubmitting} className={BUTTON_REMOVE}>
                Remove Transfer
              </button>
            </div>
          </div>
        ))}
      </section>

      {serverError ? <p className={FIELD_ERROR}>{serverError}</p> : null}

      <button type="submit" disabled={isSubmitting} className={BUTTON_PRIMARY}>
        {isSubmitting ? "Saving…" : "Save Changes"}
      </button>
    </form>
  );
}
