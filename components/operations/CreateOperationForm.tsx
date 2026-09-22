"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { createOperation } from "@/app/actions/operations";
import {
  createOperationSchema,
  type CreateOperationFormInput,
  type CreateOperationInput,
} from "@/lib/validation/operations-schema";
import { getIanaTimezones } from "@/lib/timezones";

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

const FLIGHT_DIRECTION_VALUES = ["ARRIVAL", "DEPARTURE", "CONNECTION"] as const;

const TRANSFER_TYPE_VALUES = ["AIRPORT_PICKUP", "AIRPORT_DROPOFF", "HOTEL_TO_CLINIC", "CLINIC_TO_HOTEL", "OTHER"] as const;

interface Option {
  id: string;
  label: string;
}

interface CreateOperationFormProps {
  patientId: string;
  hotels: Option[];
}

/**
 * `patientId` is fixed context from the "Schedule Trip" entry point
 * (`/operations/new?patientId=`), never a field the agent edits — sent as
 * a hidden, genuinely-registered input (not left to `defaultValues`
 * alone) so it's unambiguously part of the submitted values regardless of
 * react-hook-form's own defaultValues-vs-registered-field merge rules.
 *
 * `useFieldArray`'s `keyName` is renamed away from its default ("id") on
 * both arrays below — react-hook-form otherwise injects its own generated
 * key onto every array item under the property named `id`, which would
 * collide with (and clobber) `operationFlightSchema`/`operationTransferSchema`'s
 * own `id` field — the one `lib/services/operations.ts`'s `saveOperation`
 * actually depends on to tell "existing DB row" apart from "brand-new
 * leg." Every leg here is new, so this collision would otherwise make
 * *every* leg look like an existing row with a bogus id, and the save
 * would fail looking for a flight/transfer that was never actually saved.
 */
export function CreateOperationForm({ patientId, hotels }: CreateOperationFormProps) {
  const t = useTranslations("Operations.form");
  const router = useRouter();
  const [timezones] = useState(getIanaTimezones);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateOperationFormInput, unknown, CreateOperationInput>({
    resolver: zodResolver(createOperationSchema),
    defaultValues: {
      patientId,
      treatmentPlanId: "",
      hotelId: "",
      roomType: "",
      notes: "",
      flights: [],
      transfers: [],
    },
  });

  const flightArray = useFieldArray({ control, name: "flights", keyName: "fieldArrayKey" });
  const transferArray = useFieldArray({ control, name: "transfers", keyName: "fieldArrayKey" });

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    void (async () => {
      const result = await createOperation(values);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      router.push(`/operations/${result.data.id}`);
    })();
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <input type="hidden" {...register("patientId")} />

      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
        <span className={FIELD_LABEL}>{t("tripDetails")}</span>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="hotelId" className={FIELD_LABEL}>
              {t("hotel")}
            </label>
            <select id="hotelId" disabled={isSubmitting} className={FIELD_INPUT} {...register("hotelId")}>
              <option value="">{t("notSpecified")}</option>
              {hotels.map((hotel) => (
                <option key={hotel.id} value={hotel.id}>
                  {hotel.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="roomType" className={FIELD_LABEL}>
              {t("roomType")}
            </label>
            <input
              id="roomType"
              disabled={isSubmitting}
              placeholder={t("roomTypePlaceholder")}
              className={FIELD_INPUT}
              {...register("roomType")}
            />
          </div>
        </div>
        <div>
          <label htmlFor="notes" className={FIELD_LABEL}>
            {t("notes")}
          </label>
          <textarea id="notes" rows={3} disabled={isSubmitting} className={FIELD_INPUT} {...register("notes")} />
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
        <div className="flex items-center justify-between">
          <span className={FIELD_LABEL}>{t("flightLegs")}</span>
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
            {t("addFlight")}
          </button>
        </div>

        {flightArray.fields.length === 0 ? <p className="text-sm text-slate-400">{t("noFlights")}</p> : null}

        {flightArray.fields.map((field, index) => (
          <div key={field.fieldArrayKey} className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-3">
            <div>
              <label className={FIELD_LABEL}>{t("direction")}</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.direction`)}>
                {FLIGHT_DIRECTION_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {t(`flightDirectionFull.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("flightNumber")}</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.flightNumber`)} />
              {errors.flights?.[index]?.flightNumber ? <p className={FIELD_ERROR}>{errors.flights[index]?.flightNumber?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("airline")}</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.airline`)} />
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("scheduledAirportTime")}</label>
              <input type="datetime-local" disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.scheduledAt`)} />
              {errors.flights?.[index]?.scheduledAt ? <p className={FIELD_ERROR}>{errors.flights[index]?.scheduledAt?.message}</p> : null}
            </div>
            <div>
              {/* Timezone-critical (Task 17 Step 1.2/3.4): an explicit,
                  always-visible dropdown — never defaulted to the
                  clinic's own timezone. */}
              <label className={FIELD_LABEL}>{t("airportTimezone")}</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`flights.${index}.airportTz`)}>
                <option value="">{t("selectTimezone")}</option>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {errors.flights?.[index]?.airportTz ? <p className={FIELD_ERROR}>{errors.flights[index]?.airportTz?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("airportCode")}</label>
              <input
                disabled={isSubmitting}
                placeholder={t("airportCodePlaceholder")}
                className={FIELD_INPUT}
                {...register(`flights.${index}.airportCode`)}
              />
              {errors.flights?.[index]?.airportCode ? <p className={FIELD_ERROR}>{errors.flights[index]?.airportCode?.message}</p> : null}
            </div>
            <div className="flex items-end sm:col-span-3">
              <button type="button" onClick={() => flightArray.remove(index)} disabled={isSubmitting} className={BUTTON_REMOVE}>
                {t("removeFlight")}
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
        <div className="flex items-center justify-between">
          <span className={FIELD_LABEL}>{t("transferLegs")}</span>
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
            {t("addTransfer")}
          </button>
        </div>

        {transferArray.fields.length === 0 ? <p className="text-sm text-slate-400">{t("noTransfers")}</p> : null}

        {transferArray.fields.map((field, index) => (
          <div key={field.fieldArrayKey} className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-3">
            <div>
              <label className={FIELD_LABEL}>{t("type")}</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.type`)}>
                {TRANSFER_TYPE_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {t(`transferType.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("scheduledLocalTime")}</label>
              <input type="datetime-local" disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.scheduledAt`)} />
              {errors.transfers?.[index]?.scheduledAt ? <p className={FIELD_ERROR}>{errors.transfers[index]?.scheduledAt?.message}</p> : null}
            </div>
            <div>
              {/* Timezone-critical, same reasoning as flights' airportTz above. */}
              <label className={FIELD_LABEL}>{t("timezone")}</label>
              <select disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.timezone`)}>
                <option value="">{t("selectTimezone")}</option>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {errors.transfers?.[index]?.timezone ? <p className={FIELD_ERROR}>{errors.transfers[index]?.timezone?.message}</p> : null}
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("driverName")}</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.driverName`)} />
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("driverPhone")}</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.driverPhone`)} />
            </div>
            <div>
              <label className={FIELD_LABEL}>{t("vehicle")}</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.vehicleDetail`)} />
            </div>
            <div className="sm:col-span-2">
              <label className={FIELD_LABEL}>{t("notes")}</label>
              <input disabled={isSubmitting} className={FIELD_INPUT} {...register(`transfers.${index}.notes`)} />
            </div>
            <div className="flex items-end">
              <button type="button" onClick={() => transferArray.remove(index)} disabled={isSubmitting} className={BUTTON_REMOVE}>
                {t("removeTransfer")}
              </button>
            </div>
          </div>
        ))}
      </section>

      {serverError ? <p className={FIELD_ERROR}>{serverError}</p> : null}

      <button type="submit" disabled={isSubmitting} className={BUTTON_PRIMARY}>
        {isSubmitting ? t("scheduling") : t("scheduleTrip")}
      </button>
    </form>
  );
}
