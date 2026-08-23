"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { patientFormSchema, type PatientFormValues } from "@/lib/validation/patient-schema";
import { useOfferStore } from "@/lib/store/offer-store";

export function PatientForm() {
  const patient = useOfferStore((s) => s.patient);
  const setPatient = useOfferStore((s) => s.setPatient);

  const {
    register,
    watch,
    formState: { errors },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: patient,
    mode: "onBlur",
  });

  useEffect(() => {
    const subscription = watch((values) => setPatient(values));
    return () => subscription.unsubscribe();
  }, [watch, setPatient]);

  return (
    <form className="grid grid-cols-2 gap-3">
      <div>
        <label className="block text-xs font-medium text-zinc-600">First name</label>
        <input
          {...register("firstName")}
          className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
        />
        {errors.firstName ? (
          <p className="mt-1 text-xs text-red-600">{errors.firstName.message}</p>
        ) : null}
      </div>
      <div>
        <label className="block text-xs font-medium text-zinc-600">Last name</label>
        <input
          {...register("lastName")}
          className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
        />
        {errors.lastName ? (
          <p className="mt-1 text-xs text-red-600">{errors.lastName.message}</p>
        ) : null}
      </div>
      <div>
        <label className="block text-xs font-medium text-zinc-600">Email</label>
        <input
          {...register("email")}
          className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
        />
        {errors.email ? <p className="mt-1 text-xs text-red-600">{errors.email.message}</p> : null}
      </div>
      <div>
        <label className="block text-xs font-medium text-zinc-600">Phone</label>
        <input
          {...register("phone")}
          className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
        />
      </div>
    </form>
  );
}
