"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { getData as getCountryData } from "country-list";
import { updatePatient, type PatientDto } from "@/app/actions/patients";
import { updatePatientActionSchema, type UpdatePatientActionFormInput, type UpdatePatientActionInput } from "@/lib/validation/crm";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";

// `countryCode` is a real ISO-3166 alpha-2 code (Patient.countryCode,
// @db.Char(2)), unlike Lead.country's free-text country *name*
// (LeadInfoTab.tsx's own COUNTRY_OPTIONS) — so this picker shows the name
// but submits the code, using the same `country-list` package (guarded,
// not imported from LeadInfoTab/PatientForm.tsx) rather than a name.
const COUNTRY_CODE_OPTIONS = getCountryData()
  .map((c) => ({ code: c.code, name: c.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * Task 3.1d, Tab 1 — the inline-edit Record form. Every field maps 1:1 to
 * `updatePatientActionSchema` (lib/validation/crm.ts); submitting always
 * recomputes `completeness` server-side (lib/services/patients.ts's
 * `updatePatient`), so this form never has to reason about that score
 * itself.
 */
export function PatientRecordTab({ patient }: { patient: PatientDto }) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UpdatePatientActionFormInput, unknown, UpdatePatientActionInput>({
    resolver: zodResolver(updatePatientActionSchema),
    defaultValues: {
      patientId: patient.id,
      firstName: patient.firstName,
      lastName: patient.lastName,
      email: patient.email ?? "",
      phone: patient.phoneRaw || patient.phone || "",
      passportNo: patient.passportNo ?? "",
      // `patient.birthDate` is a full ISO instant (see app/actions/patients.ts's
      // `toPatientDto`); `<input type="date">` wants just the date part —
      // same slice LeadInfoTab.tsx's own `operationDate` field already uses.
      birthDate: patient.birthDate ? patient.birthDate.slice(0, 10) : "",
      nativeLang: patient.nativeLang ?? "",
      contactLang: patient.contactLang ?? "",
      addressLine: patient.addressLine ?? "",
      zipCode: patient.zipCode ?? "",
      city: patient.city ?? "",
      countryCode: patient.countryCode ?? "",
      weightKg: patient.weightKg != null ? String(patient.weightKg) : "",
      heightCm: patient.heightCm != null ? String(patient.heightCm) : "",
    },
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    setSaved(false);
    void (async () => {
      const result = await updatePatient(values);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    })();
  });

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-5 rounded-3xl bg-white p-6 shadow-card sm:grid-cols-2">
      <div>
        <label htmlFor="patientFirstName" className={FIELD_LABEL}>
          First name
        </label>
        <input id="patientFirstName" {...register("firstName")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.firstName ? <p className={FIELD_ERROR}>{errors.firstName.message}</p> : null}
      </div>

      <div>
        <label htmlFor="patientLastName" className={FIELD_LABEL}>
          Last name
        </label>
        <input id="patientLastName" {...register("lastName")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.lastName ? <p className={FIELD_ERROR}>{errors.lastName.message}</p> : null}
      </div>

      <div>
        <label htmlFor="patientEmail" className={FIELD_LABEL}>
          Email
        </label>
        <input id="patientEmail" type="email" {...register("email")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.email ? <p className={FIELD_ERROR}>{errors.email.message}</p> : null}
      </div>

      <div>
        <label htmlFor="patientPhone" className={FIELD_LABEL}>
          Phone
        </label>
        <input id="patientPhone" {...register("phone")} disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientPassportNo" className={FIELD_LABEL}>
          Passport number
        </label>
        <input id="patientPassportNo" {...register("passportNo")} disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientBirthDate" className={FIELD_LABEL}>
          Date of birth
        </label>
        <input id="patientBirthDate" type="date" {...register("birthDate")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.birthDate ? <p className={FIELD_ERROR}>{errors.birthDate.message}</p> : null}
      </div>

      <div>
        <label htmlFor="patientCountryCode" className={FIELD_LABEL}>
          Country
        </label>
        <select id="patientCountryCode" {...register("countryCode")} disabled={isSubmitting} className={FIELD_INPUT}>
          <option value="">Select a country…</option>
          {COUNTRY_CODE_OPTIONS.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </select>
        {errors.countryCode ? <p className={FIELD_ERROR}>{errors.countryCode.message}</p> : null}
      </div>

      <div>
        <label htmlFor="patientCity" className={FIELD_LABEL}>
          City
        </label>
        <input id="patientCity" {...register("city")} disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientAddressLine" className={FIELD_LABEL}>
          Address
        </label>
        <input id="patientAddressLine" {...register("addressLine")} disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientZipCode" className={FIELD_LABEL}>
          Zip / postal code
        </label>
        <input id="patientZipCode" {...register("zipCode")} disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientNativeLang" className={FIELD_LABEL}>
          Native language
        </label>
        <input id="patientNativeLang" {...register("nativeLang")} placeholder="e.g. en, tr, de" disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientContactLang" className={FIELD_LABEL}>
          Contact language
        </label>
        <input id="patientContactLang" {...register("contactLang")} placeholder="e.g. en, tr, de" disabled={isSubmitting} className={FIELD_INPUT} />
      </div>

      <div>
        <label htmlFor="patientWeightKg" className={FIELD_LABEL}>
          Weight (kg)
        </label>
        <input id="patientWeightKg" type="number" {...register("weightKg")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.weightKg ? <p className={FIELD_ERROR}>{errors.weightKg.message}</p> : null}
      </div>

      <div>
        <label htmlFor="patientHeightCm" className={FIELD_LABEL}>
          Height (cm)
        </label>
        <input id="patientHeightCm" type="number" {...register("heightCm")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.heightCm ? <p className={FIELD_ERROR}>{errors.heightCm.message}</p> : null}
      </div>

      <div className="flex items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? "Saving…" : "Save"}
        </button>
        {saved ? <span className="text-xs font-semibold text-emerald-600">Saved</span> : null}
        {serverError ? <span className="text-xs font-medium text-red-600">{serverError}</span> : null}
      </div>
    </form>
  );
}
