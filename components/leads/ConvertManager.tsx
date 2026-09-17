"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { convertLead, type LeadDetailDto, type PatientMatchDto, type PatientMatchesDto } from "@/app/actions/leads";
import {
  patientConversionInputSchema,
  type PatientConversionFormInput,
  type PatientConversionInput,
} from "@/lib/validation/crm";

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

/** Best-effort split of a Lead's single free-text `fullName` into the
 * `firstName`/`lastName` a Patient record actually needs — the first token
 * is the first name, everything else the last name. A single-word (or
 * blank) name leaves `lastName` empty for the agent to fill in themselves;
 * there's no reliable way to split it further from a free-text field alone. */
function splitFullName(fullName: string | null): { firstName: string; lastName: string } {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

interface ConvertManagerProps {
  lead: LeadDetailDto;
  matches: PatientMatchesDto;
}

type ViewState = "matches" | "create";

/**
 * Orchestrates the whole Convert flow client-side: no matches jumps
 * straight to a pre-filled "Create New Patient" form; any matches show a
 * comparison panel first, with an explicit escape hatch ("Ignore Matches &
 * Create New Patient") into that same form. Either path ends in the same
 * success state — `convertLead` (app/actions/leads.ts) returns one
 * `patientId` regardless of which mode produced it.
 */
export function ConvertManager({ lead, matches }: ConvertManagerProps) {
  const hasMatches = matches.exact.length > 0 || matches.fuzzy.length > 0;
  const [view, setView] = useState<ViewState>(hasMatches ? "matches" : "create");
  const [convertedPatientId, setConvertedPatientId] = useState<string | null>(null);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  const handleLink = async (patientId: string, applyUpdates: boolean) => {
    setLinkingId(patientId);
    setLinkError(null);

    const { firstName, lastName } = splitFullName(lead.fullName);
    const result = await convertLead({
      id: lead.id,
      mode: "LINK",
      patientId,
      applyUpdates: applyUpdates
        ? {
            firstName: firstName || undefined,
            lastName: lastName || undefined,
            email: lead.email || undefined,
            phone: lead.phoneRaw || undefined,
            countryOfResidence: lead.country || undefined,
            gender: (lead.gender as PatientConversionInput["gender"]) || undefined,
          }
        : undefined,
    });

    setLinkingId(null);
    if ("error" in result) {
      setLinkError(result.error);
      return;
    }
    setConvertedPatientId(result.data.patientId);
  };

  if (convertedPatientId) {
    return <SuccessBanner patientId={convertedPatientId} leadId={lead.id} />;
  }

  if (view === "create") {
    return (
      <div className="flex flex-col gap-4">
        {hasMatches ? (
          <button
            type="button"
            onClick={() => setView("matches")}
            className="w-fit text-xs font-bold uppercase tracking-[.12em] text-slate-400 underline transition hover:text-navy-800"
          >
            &larr; Back to matches
          </button>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
            No existing patient looks like a match for this lead — create a new patient record below.
          </div>
        )}
        <CreatePatientForm leadId={lead.id} lead={lead} onConverted={setConvertedPatientId} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="m-0 text-sm font-bold text-amber-700">Matches found</p>
        <p className="m-0 mt-1 text-xs text-amber-700">
          Review the possible matches below before creating a new patient record — linking avoids a duplicate.
        </p>
      </div>

      {matches.exact.length > 0 ? (
        <MatchGroup
          title="Exact matches"
          hint="Same phone number or email address."
          matches={matches.exact}
          lead={lead}
          onLink={handleLink}
          linkingId={linkingId}
        />
      ) : null}

      {matches.fuzzy.length > 0 ? (
        <MatchGroup
          title="Possible matches"
          hint="Similar name."
          matches={matches.fuzzy}
          lead={lead}
          onLink={handleLink}
          linkingId={linkingId}
        />
      ) : null}

      {linkError ? <p className={FIELD_ERROR}>{linkError}</p> : null}

      <button
        type="button"
        onClick={() => setView("create")}
        className="w-fit rounded-full border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-slate-600 shadow-sm transition hover:bg-slate-50"
      >
        Ignore Matches &amp; Create New Patient
      </button>
    </div>
  );
}

function MatchGroup({
  title,
  hint,
  matches,
  lead,
  onLink,
  linkingId,
}: {
  title: string;
  hint: string;
  matches: PatientMatchDto[];
  lead: LeadDetailDto;
  onLink: (patientId: string, applyUpdates: boolean) => void;
  linkingId: string | null;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">{title}</h2>
        <p className="m-0 mt-0.5 text-xs text-slate-400">{hint}</p>
      </div>
      {matches.map((patient) => (
        <MatchCard key={patient.id} patient={patient} lead={lead} onLink={onLink} isLinking={linkingId === patient.id} />
      ))}
    </div>
  );
}

function MatchCard({
  patient,
  lead,
  onLink,
  isLinking,
}: {
  patient: PatientMatchDto;
  lead: LeadDetailDto;
  onLink: (patientId: string, applyUpdates: boolean) => void;
  isLinking: boolean;
}) {
  const [applyUpdates, setApplyUpdates] = useState(false);
  const patientName = `${patient.firstName} ${patient.lastName}`.trim();

  const rows: Array<[label: string, leadValue: string, patientValue: string]> = [
    ["Name", lead.fullName || "—", patientName || "—"],
    ["Phone", lead.phoneRaw || "—", patient.phone || "—"],
    ["Email", lead.email || "—", patient.email || "—"],
    ["Gender", lead.gender || "—", patient.gender || "—"],
    ["Country", lead.country || "—", patient.countryOfResidence || "—"],
  ];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
      <div className="grid grid-cols-[minmax(0,72px)_1fr_1fr] items-baseline gap-x-4 gap-y-2 text-sm">
        <span />
        <span className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">This Lead</span>
        <span className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Existing Patient</span>
        {rows.map(([label, leadValue, patientValue]) => (
          <Fragment key={label}>
            <span className="text-xs font-semibold text-slate-400">{label}</span>
            <span className="truncate text-navy-800">{leadValue}</span>
            <span className={`truncate ${leadValue !== "—" && leadValue !== patientValue ? "font-bold text-amber-600" : "text-navy-800"}`}>
              {patientValue}
            </span>
          </Fragment>
        ))}
      </div>

      <label className="mt-4 flex items-start gap-2 text-xs font-semibold text-slate-500">
        <input
          type="checkbox"
          checked={applyUpdates}
          onChange={(e) => setApplyUpdates(e.target.checked)}
          className="mt-0.5"
        />
        Also update this patient&apos;s info with the lead&apos;s details shown above
      </label>

      <button
        type="button"
        onClick={() => onLink(patient.id, applyUpdates)}
        disabled={isLinking}
        className="mt-3 w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isLinking ? "Linking…" : "Link to This Patient"}
      </button>
    </div>
  );
}

function CreatePatientForm({
  leadId,
  lead,
  onConverted,
}: {
  leadId: string;
  lead: LeadDetailDto;
  onConverted: (patientId: string) => void;
}) {
  const { firstName, lastName } = splitFullName(lead.fullName);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PatientConversionFormInput, unknown, PatientConversionInput>({
    resolver: zodResolver(patientConversionInputSchema),
    defaultValues: {
      firstName,
      lastName,
      email: lead.email || "",
      phone: lead.phoneRaw || "",
      caseId: "",
      age: "",
      gender: lead.gender ?? "",
      countryOfResidence: lead.country || "",
    },
  });

  const [serverError, setServerError] = useState<string | null>(null);

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    void (async () => {
      const result = await convertLead({ id: leadId, mode: "CREATE", patientInput: values });
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      onConverted(result.data.patientId);
    })();
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5 rounded-3xl bg-white p-7 shadow-card">
      <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Create New Patient</h2>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className={FIELD_LABEL}>
            First name *
          </label>
          <input id="firstName" required disabled={isSubmitting} className={FIELD_INPUT} {...register("firstName")} />
          {errors.firstName ? <p className={FIELD_ERROR}>{errors.firstName.message}</p> : null}
        </div>

        <div>
          <label htmlFor="lastName" className={FIELD_LABEL}>
            Last name *
          </label>
          <input id="lastName" required disabled={isSubmitting} className={FIELD_INPUT} {...register("lastName")} />
          {errors.lastName ? <p className={FIELD_ERROR}>{errors.lastName.message}</p> : null}
        </div>

        <div>
          <label htmlFor="email" className={FIELD_LABEL}>
            Email
          </label>
          <input id="email" type="email" disabled={isSubmitting} className={FIELD_INPUT} {...register("email")} />
          {errors.email ? <p className={FIELD_ERROR}>{errors.email.message}</p> : null}
        </div>

        <div>
          <label htmlFor="phone" className={FIELD_LABEL}>
            Phone
          </label>
          <input id="phone" disabled={isSubmitting} className={FIELD_INPUT} {...register("phone")} />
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
          <label htmlFor="countryOfResidence" className={FIELD_LABEL}>
            Country
          </label>
          <input id="countryOfResidence" disabled={isSubmitting} className={FIELD_INPUT} {...register("countryOfResidence")} />
        </div>

        <div>
          <label htmlFor="age" className={FIELD_LABEL}>
            Age
          </label>
          <input id="age" type="number" min={0} max={120} disabled={isSubmitting} className={FIELD_INPUT} {...register("age")} />
          {errors.age ? <p className={FIELD_ERROR}>{errors.age.message}</p> : null}
        </div>

        <div>
          <label htmlFor="caseId" className={FIELD_LABEL}>
            Case ID
          </label>
          <input id="caseId" disabled={isSubmitting} className={FIELD_INPUT} {...register("caseId")} />
        </div>
      </div>

      {serverError ? <p className={FIELD_ERROR}>{serverError}</p> : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-2 w-fit rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting ? "Creating…" : "Create Patient"}
      </button>
    </form>
  );
}

/** Two large, clear next steps once a Lead has become a Patient — matches
 * this task's own spec exactly. "Go to Patient Record" points at
 * `/patients/[id]`, a route no task has built yet (out of scope here — see
 * the final report); "Create Offer" points at `/create?patientId=&leadId=`
 * — now that the Phase 1 finale wired that query string into the Offer
 * Builder's own prehydration (`getPrehydrationData`, app/actions/
 * treatments.ts, read by `CreateOfferPageClient.tsx`), this pre-fills the
 * new offer's patient details and surfaces the lead's assigned services as
 * a reference panel, closing the gap the Task 12.5 report flagged. */
function SuccessBanner({ patientId, leadId }: { patientId: string; leadId: string }) {
  return (
    <div className="flex flex-col items-center gap-5 rounded-3xl bg-white p-10 text-center shadow-card">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-mint-100 text-2xl text-mint-600">✓</span>
      <div>
        <h2 className="m-0 text-xl font-extrabold text-navy-800">Lead converted</h2>
        <p className="m-0 mt-1 text-sm text-slate-500">This lead is now linked to a patient record.</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link
          href={`/patients/${patientId}`}
          className="rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          Go to Patient Record
        </Link>
        <Link
          href={`/create?patientId=${patientId}&leadId=${leadId}`}
          className="rounded-full border border-navy-800/20 bg-white px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-navy-800 shadow-sm transition hover:bg-navy-50"
        >
          Create Offer
        </Link>
      </div>
    </div>
  );
}
