"use client";

import { useState, type FocusEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getData as getCountryData } from "country-list";
import type { Service, Source, Stage, Team } from "@prisma/client";
import { checkPhoneDuplicate, createLead } from "@/app/actions/leads";
import { createLeadSchema, type CreateLeadFormInput, type CreateLeadInput } from "@/lib/validation/crm";
import { parsePhone } from "@/lib/phone";
import type { AssignableAgent, PhoneDuplicateSummary } from "@/lib/services/leads";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";

const GENDER_OPTIONS = [
  { value: "", label: "Prefer not to say" },
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER", label: "Other" },
  { value: "UNDISCLOSED", label: "Undisclosed" },
];

// Same ISO source used by components/offer/PatientForm.tsx (guarded — not
// imported from there) and definitions/countries/CountriesTable.tsx: free-
// text country *names*, matching how `Patient.countryOfResidence` already
// stores country everywhere else in this app, not an ISO code.
const COUNTRY_OPTIONS = getCountryData()
  .map((c) => c.name)
  .sort((a, b) => a.localeCompare(b));

interface LeadCreateFormProps {
  stages: Stage[];
  sources: Source[];
  teams: Team[];
  services: Service[];
  agents: AssignableAgent[];
  currentUserId: string;
}

export function LeadCreateForm({ stages, sources, teams, services, agents, currentUserId }: LeadCreateFormProps) {
  const router = useRouter();

  // Smart defaults (Task 8 Step 3): Stage -> first NEW-kind stage, Source
  // -> first MANUAL-kind source, Assigned Agent -> the current user. Falls
  // back to "" (no selection) if a clinic has somehow archived every stage
  // of that kind — the <select>'s own required/validation still catches it.
  const defaultStageId = stages.find((s) => s.kind === "NEW")?.id ?? "";
  const defaultSourceId = sources.find((s) => s.kind === "MANUAL")?.id ?? "";

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateLeadFormInput, unknown, CreateLeadInput>({
    resolver: zodResolver(createLeadSchema),
    defaultValues: {
      fullName: "",
      phone: "",
      email: "",
      country: "",
      gender: undefined,
      teamId: undefined,
      assignedToId: currentUserId,
      sourceId: defaultSourceId,
      stageId: defaultStageId,
      serviceIds: [],
    },
  });

  // `serviceIds` has a Zod `.default([])`, which only applies to the
  // *parsed output* — the raw form-input type (what `watch` returns here,
  // now that `useForm` is typed against `CreateLeadFormInput`) still marks
  // it optional, so this needs its own fallback.
  const selectedServiceIds = watch("serviceIds") ?? [];

  const [duplicateSummary, setDuplicateSummary] = useState<PhoneDuplicateSummary | null>(null);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const handlePhoneBlur = (e: FocusEvent<HTMLInputElement>) => {
    setDuplicateSummary(null);
    const raw = e.target.value.trim();
    if (!raw) return;

    const parsed = parsePhone(raw);
    if (!parsed.e164) return;

    setIsCheckingDuplicate(true);
    checkPhoneDuplicate(parsed.e164)
      .then((summary) => {
        if (summary.leads.length > 0 || summary.patients.length > 0) setDuplicateSummary(summary);
      })
      .catch(() => {
        // Advisory only — a failed duplicate check must never block the
        // form. Silently give up; the agent can still see/search manually.
      })
      .finally(() => setIsCheckingDuplicate(false));
  };

  const toggleService = (id: string) => {
    const next = selectedServiceIds.includes(id)
      ? selectedServiceIds.filter((serviceId) => serviceId !== id)
      : [...selectedServiceIds, id];
    setValue("serviceIds", next, { shouldDirty: true });
  };

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    void (async () => {
      const result = await createLead(values);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      router.push(`/leads/${result.data.id}`);
    })();
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5 rounded-4xl bg-white p-7 shadow-card">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="fullName" className={FIELD_LABEL}>
            Full name
          </label>
          <input id="fullName" {...register("fullName")} disabled={isSubmitting} className={FIELD_INPUT} />
          {errors.fullName ? <p className={FIELD_ERROR}>{errors.fullName.message}</p> : null}
        </div>

        <div>
          <label htmlFor="phone" className={FIELD_LABEL}>
            Phone *
          </label>
          <input
            id="phone"
            required
            disabled={isSubmitting}
            className={FIELD_INPUT}
            {...register("phone", { onBlur: handlePhoneBlur })}
          />
          {errors.phone ? <p className={FIELD_ERROR}>{errors.phone.message}</p> : null}
          {isCheckingDuplicate ? <p className="mt-1 text-xs text-slate-400">Checking for duplicates…</p> : null}
          {duplicateSummary ? (
            <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
              <p className="m-0 text-xs font-bold text-amber-700">Matches found:</p>
              <ul className="mt-1 flex flex-col gap-1">
                {duplicateSummary.leads.map((lead) => (
                  <li key={`lead-${lead.id}`} className="text-xs text-amber-700">
                    <Link href={`/leads/${lead.id}`} className="font-semibold underline hover:text-amber-900">
                      {lead.fullName}
                    </Link>{" "}
                    is already a Lead.
                  </li>
                ))}
                {duplicateSummary.patients.map((patient) => (
                  <li key={`patient-${patient.id}`} className="text-xs text-amber-700">
                    <Link href="/history" className="font-semibold underline hover:text-amber-900">
                      {patient.fullName}
                    </Link>{" "}
                    is already a Patient.
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div>
          <label htmlFor="email" className={FIELD_LABEL}>
            Email
          </label>
          <input id="email" type="email" disabled={isSubmitting} className={FIELD_INPUT} {...register("email")} />
          {errors.email ? <p className={FIELD_ERROR}>{errors.email.message}</p> : null}
        </div>

        <div>
          <label htmlFor="country" className={FIELD_LABEL}>
            Country
          </label>
          <select id="country" disabled={isSubmitting} className={FIELD_INPUT} {...register("country")}>
            <option value="">Select a country…</option>
            {COUNTRY_OPTIONS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="gender" className={FIELD_LABEL}>
            Gender
          </label>
          <select id="gender" disabled={isSubmitting} className={FIELD_INPUT} {...register("gender")}>
            {GENDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="assignedToId" className={FIELD_LABEL}>
            Assigned agent
          </label>
          <select id="assignedToId" disabled={isSubmitting} className={FIELD_INPUT} {...register("assignedToId")}>
            <option value="">Unassigned</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="teamId" className={FIELD_LABEL}>
            Team
          </label>
          <select id="teamId" disabled={isSubmitting} className={FIELD_INPUT} {...register("teamId")}>
            <option value="">No team</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sourceId" className={FIELD_LABEL}>
            Source *
          </label>
          <select id="sourceId" required disabled={isSubmitting} className={FIELD_INPUT} {...register("sourceId")}>
            <option value="">Select a source…</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </select>
          {errors.sourceId ? <p className={FIELD_ERROR}>{errors.sourceId.message}</p> : null}
        </div>

        <div>
          <label htmlFor="stageId" className={FIELD_LABEL}>
            Stage *
          </label>
          <select id="stageId" required disabled={isSubmitting} className={FIELD_INPUT} {...register("stageId")}>
            <option value="">Select a stage…</option>
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </select>
          {errors.stageId ? <p className={FIELD_ERROR}>{errors.stageId.message}</p> : null}
        </div>
      </div>

      <div>
        <span className={FIELD_LABEL}>Services</span>
        {services.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-400">No services configured yet.</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-2">
            {services.map((service) => {
              const checked = selectedServiceIds.includes(service.id);
              return (
                <label
                  key={service.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    checked ? "border-navy-800 bg-navy-800 text-white" : "border-slate-300 text-slate-600 hover:bg-navy-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isSubmitting}
                    onChange={() => toggleService(service.id)}
                    className="sr-only"
                  />
                  {service.nameEn}
                </label>
              );
            })}
          </div>
        )}
      </div>

      {serverError ? <p className={FIELD_ERROR}>{serverError}</p> : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-2 w-fit rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting ? "Saving…" : "Create Lead"}
      </button>
    </form>
  );
}
