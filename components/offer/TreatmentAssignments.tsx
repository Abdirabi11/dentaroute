"use client";

import { useEffect, useState } from "react";
import { useOfferStore } from "@/lib/store/offer-store";
import { getOfferAssignmentOptions, type OfferAssignmentOption } from "@/app/actions/treatments";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_SELECT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

interface AssignmentOptions {
  doctors: OfferAssignmentOption[];
  hospitals: OfferAssignmentOption[];
  bankAccounts: OfferAssignmentOption[];
}

const EMPTY_OPTIONS: AssignmentOptions = { doctors: [], hospitals: [], bankAccounts: [] };

/**
 * Doctor/Hospital/Bank Account pickers for this offer — Phase 1 CRM
 * definitions, threaded into the saved plan (`saveTreatmentPlan`) and the
 * PDF (`OfferDocument`/`TreatmentPolicyPage`) once selected. Placed next to
 * the Financial Summary since it answers the same "who's treating this
 * patient, where, and how will they pay" questions right before the
 * offer's final total.
 *
 * Only *active* definitions are offered (`getOfferAssignmentOptions`) — a
 * plan resumed for editing whose previously-selected doctor/hospital/bank
 * account has since been archived will show that dropdown blank rather
 * than the archived option, since there's nowhere to source its label from
 * once it's excluded from the active list. A known, narrow gap, not
 * silently swallowed data: the underlying id stays in the store and would
 * still round-trip through an unrelated save untouched, it just has
 * nothing to display here until a different one is chosen.
 */
export function TreatmentAssignments() {
  const doctorId = useOfferStore((s) => s.doctorId);
  const hospitalId = useOfferStore((s) => s.hospitalId);
  const bankAccountId = useOfferStore((s) => s.bankAccountId);
  const setDoctorId = useOfferStore((s) => s.setDoctorId);
  const setHospitalId = useOfferStore((s) => s.setHospitalId);
  const setBankAccountId = useOfferStore((s) => s.setBankAccountId);

  const [options, setOptions] = useState<AssignmentOptions>(EMPTY_OPTIONS);

  // Best-effort, same pattern as OfferBuilder.tsx's catalog/clinic-settings
  // fetches: a failure here just leaves every dropdown showing only its
  // placeholder option, never blocks the builder from working.
  useEffect(() => {
    getOfferAssignmentOptions()
      .then(setOptions)
      .catch(() => {});
  }, []);

  return (
    <section className="grid w-full grid-cols-1 gap-5 rounded-4xl bg-white p-6 shadow-card sm:grid-cols-3">
      <div>
        <label htmlFor="offer-doctor" className={FIELD_LABEL}>
          Attending Doctor
        </label>
        <select
          id="offer-doctor"
          value={doctorId ?? ""}
          onChange={(e) => setDoctorId(e.target.value || null)}
          className={FIELD_SELECT}
        >
          <option value="">Use clinic default</option>
          {options.doctors.map((doctor) => (
            <option key={doctor.id} value={doctor.id}>
              {doctor.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="offer-hospital" className={FIELD_LABEL}>
          Hospital
        </label>
        <select
          id="offer-hospital"
          value={hospitalId ?? ""}
          onChange={(e) => setHospitalId(e.target.value || null)}
          className={FIELD_SELECT}
        >
          <option value="">Not specified</option>
          {options.hospitals.map((hospital) => (
            <option key={hospital.id} value={hospital.id}>
              {hospital.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="offer-bank-account" className={FIELD_LABEL}>
          Bank Account
        </label>
        <select
          id="offer-bank-account"
          value={bankAccountId ?? ""}
          onChange={(e) => setBankAccountId(e.target.value || null)}
          className={FIELD_SELECT}
        >
          <option value="">Not specified</option>
          {options.bankAccounts.map((bankAccount) => (
            <option key={bankAccount.id} value={bankAccount.id}>
              {bankAccount.label}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
