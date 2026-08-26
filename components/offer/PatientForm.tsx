"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  patientFormSchema,
  type PatientFormInput,
  type PatientFormValues,
} from "@/lib/validation/patient-schema";
import { useOfferStore } from "@/lib/store/offer-store";
import type { PatientDetails } from "@/lib/types";

const CELL = "rounded-[18px] border border-slate-200 bg-navy-50 px-5 py-4 shadow-sm";
const CELL_LABEL = "mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const CELL_INPUT =
  "w-full border-0 bg-transparent p-0 text-[17px] font-bold tabular-nums tracking-[-.01em] text-navy-800 placeholder:font-medium placeholder:text-slate-300 focus:outline-none";
const CELL_ERROR = "mt-1 text-xs font-medium text-red-600";

export function PatientForm() {
  const patient = useOfferStore((s) => s.patient);
  const setPatient = useOfferStore((s) => s.setPatient);

  const {
    register,
    watch,
    formState: { errors },
  } = useForm<PatientFormInput, unknown, PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: patient,
    mode: "onBlur",
  });

  useEffect(() => {
    // `watch` streams raw, unresolved field values — zod's coercion only
    // runs through `handleSubmit`, so `age` arrives here as whatever the
    // <input> holds (a string, or "" when empty). Normalize it by hand
    // before it reaches the store, which expects a real `number | undefined`.
    const subscription = watch((values) => {
      const rawAge = values.age as unknown;
      const age = rawAge === "" || rawAge == null ? undefined : Number(rawAge);
      // `caseId` is deliberately excluded: it's no longer an RHF-registered
      // field (see the input below), so `values.caseId` is always whatever
      // `defaultValues` captured at mount — stale the instant the
      // client-side generator (app/(protected)/create/page.tsx) fills in
      // the real id. Spreading it here would overwrite that real id with
      // the stale one on every single keystroke in any other field.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { caseId: _caseId, ...rest } = values;
      setPatient({
        ...rest,
        age: age !== undefined && Number.isFinite(age) ? age : undefined,
        gender: values.gender || undefined,
      } as Partial<PatientDetails>);
    });
    return () => subscription.unsubscribe();
  }, [watch, setPatient]);

  return (
    <section className="bg-white px-6 pb-9 pt-8 sm:px-10">
      <div className="mb-5 flex items-center gap-3.5">
        <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Patient Record</h2>
        <span className="h-px flex-1 bg-[linear-gradient(90deg,rgba(11,31,58,.14),transparent)]" />
      </div>

      <form className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className={CELL}>
          <label className={CELL_LABEL}>First name</label>
          <input {...register("firstName")} placeholder="—" className={CELL_INPUT} />
          {errors.firstName ? <p className={CELL_ERROR}>{errors.firstName.message}</p> : null}
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Last name</label>
          <input {...register("lastName")} placeholder="—" className={CELL_INPUT} />
          {errors.lastName ? <p className={CELL_ERROR}>{errors.lastName.message}</p> : null}
        </div>
        <div className="rounded-[18px] border border-slate-200 bg-slate-100 px-5 py-4 shadow-sm">
          <label className={CELL_LABEL}>Case ID</label>
          <div className="flex items-center gap-1.5">
            <input
              // Not `register("caseId")`: this field is never user-edited,
              // and the id is generated *after* this form has already
              // mounted (app/(protected)/create/page.tsx's client-only
              // effect — see lib/store/offer-store.ts's hydration note).
              // React Hook Form only reflects `defaultValues` captured at
              // mount, so a registered field would keep showing "" forever;
              // reading straight from the store instead means this always
              // shows the live value. Not `disabled` either — same
              // reasoning as `readOnly` below, applied to a plain input.
              value={patient.caseId ?? ""}
              readOnly
              placeholder="Generating…"
              suppressHydrationWarning
              className={`${CELL_INPUT} cursor-not-allowed select-all text-slate-400`}
            />
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-none text-slate-300"
              aria-hidden="true"
            >
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </div>
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Age</label>
          <input type="number" {...register("age")} placeholder="—" className={CELL_INPUT} />
          {errors.age ? <p className={CELL_ERROR}>{errors.age.message}</p> : null}
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Gender</label>
          <select {...register("gender")} className={`${CELL_INPUT} cursor-pointer`}>
            <option value="">Not specified</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
            <option value="OTHER">Other</option>
            <option value="UNDISCLOSED">Prefer not to say</option>
          </select>
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Country of residence</label>
          <input {...register("countryOfResidence")} placeholder="—" className={CELL_INPUT} />
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Email</label>
          <input {...register("email")} placeholder="—" className={CELL_INPUT} />
          {errors.email ? <p className={CELL_ERROR}>{errors.email.message}</p> : null}
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Phone</label>
          <input {...register("phone")} placeholder="—" className={CELL_INPUT} />
        </div>
      </form>
    </section>
  );
}
