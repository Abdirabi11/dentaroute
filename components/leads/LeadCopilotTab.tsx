"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { getData as getCountryData } from "country-list";
import { AlertTriangle, Check, Copy, Info, Sparkles } from "lucide-react";
import { applyCopilotExtractionAction, runCopilotAction, type CopilotRunDto, type CopilotSourceDto } from "@/app/actions/copilot";
import type { LeadDetailDto } from "@/app/actions/leads";
import { matchCountryName } from "@/lib/country-match";
import { COPILOT_LANGUAGES, URGENCY_VALUES, type ApplyCopilotExtractionInput, type IntakeExtraction } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * AI Intake Copilot panel: paste a message, review what was read from it,
 * copy the suggested reply. Nothing is saved to the lead until "Apply", and
 * nothing is ever sent to the patient from here.
 *
 * Patient text and drafts use dir="auto": an Arabic message has to read
 * right to left inside this left-to-right interface.
 * ---------------------------------------------------------------------- */

const LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const PRIMARY_BUTTON =
  "inline-flex w-fit items-center gap-2 rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const CARD = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-border dark:bg-card";

const COUNTRY_OPTIONS = getCountryData()
  .map((c) => c.name)
  .sort((a, b) => a.localeCompare(b));

export interface CopilotServiceOption {
  id: string;
  nameEn: string;
  nameTr: string | null;
}

interface LeadCopilotTabProps {
  lead: LeadDetailDto;
  services: CopilotServiceOption[];
  maxChars: number;
  isAdmin: boolean;
}

export function LeadCopilotTab({ lead, services, maxChars, isAdmin }: LeadCopilotTabProps) {
  const t = useTranslations("Copilot");
  const [text, setText] = useState("");
  const [run, setRun] = useState<CopilotRunDto | null>(null);
  /** Bumped per result, so each one starts with fresh review state. */
  const [runCount, setRunCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const analyse = () => {
    setError(null);
    startTransition(async () => {
      const result = await runCopilotAction({ text, leadId: lead.id });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setRun(result.data);
      setRunCount((count) => count + 1);
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <section className={CARD}>
        <label htmlFor="copilotMessage" className={LABEL}>
          {t("input.label")}
        </label>
        <textarea
          id="copilotMessage"
          dir="auto"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={isPending}
          placeholder={t("input.placeholder")}
          className={`${INPUT} mt-1.5`}
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={analyse} disabled={isPending || !text.trim() || text.length > maxChars} className={PRIMARY_BUTTON}>
            <Sparkles size={14} aria-hidden="true" />
            {isPending ? t("input.analysing") : t("input.analyse")}
          </button>
          <CharacterCount length={text.length} max={maxChars} />
          {run?.extraction && !run.simulated ? (
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{t("input.detected", { language: t(`languages.${run.extraction.detectedLanguage}`) })}</span>
          ) : null}
        </div>
        <p className="m-0 mt-3 text-xs text-slate-500 dark:text-muted-foreground">{t("input.privacy")}</p>
        {error ? (
          <p role="alert" className="m-0 mt-3 text-xs font-medium text-red-600">
            {error}
          </p>
        ) : null}
      </section>

      <div aria-live="polite" className="flex flex-col gap-5">
        {run ? <RunResult key={runCount} run={run} lead={lead} services={services} isAdmin={isAdmin} /> : null}
      </div>
    </div>
  );
}

export function CharacterCount({ length, max }: { length: number; max: number }) {
  const t = useTranslations("Copilot");
  const format = useFormatter();
  return (
    <span className={`text-xs font-medium tabular-nums ${length > max ? "text-red-600" : "text-slate-500"}`}>
      {t("input.counter", { count: format.number(length), max: format.number(max) })}
    </span>
  );
}

export function Notice({ tone, children }: { tone: "warning" | "info"; children: ReactNode }) {
  const Icon = tone === "warning" ? AlertTriangle : Info;
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${tone === "warning" ? "border-amber-300 bg-amber-50 text-amber-800" : "border-blue-200 bg-blue-50 text-blue-800"}`}>
      <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

type OutcomeKey = "injection" | "refused" | "empty" | "rateLimited" | "timeout" | "unreadable" | "unavailable";

/** The explanation for a run that has no draft, or null if it worked. */
export function outcomeKey(run: CopilotRunDto): OutcomeKey | null {
  switch (run.status) {
    case "COMPLETED":
      return null;
    case "REFUSED":
      return run.failureCode === "INJECTION_SUSPECTED" ? "injection" : "refused";
    case "RETRIEVAL_EMPTY":
      return "empty";
    case "RATE_LIMITED":
      return "rateLimited";
    case "EXTRACTION_FAILED":
      return "unreadable";
    default:
      return run.failureCode === "TIMEOUT" ? "timeout" : "unavailable";
  }
}

function RunResult({ run, lead, services, isAdmin }: { run: CopilotRunDto } & Omit<LeadCopilotTabProps, "maxChars">) {
  const t = useTranslations("Copilot");
  const outcome = outcomeKey(run);
  return (
    <>
      {run.simulated ? <Notice tone="warning">{t("simulated")}</Notice> : null}
      {outcome ? <Notice tone="warning">{t(`outcomes.${outcome}`)}</Notice> : null}
      {run.extraction ? <ExtractionReview run={run} extraction={run.extraction} lead={lead} services={services} /> : null}
      {run.status === "COMPLETED" ? <DraftReply run={run} isAdmin={isAdmin} /> : null}
    </>
  );
}

/* ------------------------------------------------------ extraction review */

type FieldId = "fullName" | "country" | "contactLang" | "treatmentInterest" | "services" | "hasXray" | "urgency";

function ExtractionReview({ run, extraction, lead, services }: { run: CopilotRunDto; extraction: IntakeExtraction; lead: LeadDetailDto; services: CopilotServiceOption[] }) {
  const t = useTranslations("Copilot");
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  const linked = new Set(lead.services.map((service) => service.serviceId));
  const matchedIds = new Set(extraction.requestedTreatments.map((treatment) => treatment.matchedServiceId));
  const matchedServices = services.filter((service) => matchedIds.has(service.id));
  const newServices = matchedServices.filter((service) => !linked.has(service.id));

  const [fullName, setFullName] = useState(extraction.patient.name ?? "");
  const [country, setCountry] = useState(matchCountryName(extraction.patient.country) ?? "");
  const [contactLang, setContactLang] = useState(extraction.patient.contactLanguage);
  const [treatmentInterest, setTreatmentInterest] = useState(extraction.requestedTreatments.map((treatment) => treatment.rawText).join(", "));
  const [hasXray, setHasXray] = useState(extraction.hasXray);
  const [urgency, setUrgency] = useState(extraction.urgencyStated);

  // Ticked by default only where the lead has nothing yet: replacing what
  // someone already entered should be a deliberate choice.
  const [selected, setSelected] = useState<Record<FieldId, boolean>>({
    fullName: !lead.fullName,
    country: !lead.country && country !== "",
    contactLang: !lead.contactLang,
    treatmentInterest: !lead.treatmentInterest,
    services: true,
    hasXray: lead.hasXray === null,
    urgency: !lead.urgency,
  });

  const stated: Record<FieldId, boolean> = {
    fullName: extraction.patient.name !== null,
    country: extraction.patient.country !== null,
    contactLang: contactLang !== null,
    treatmentInterest: extraction.requestedTreatments.length > 0,
    services: newServices.length > 0,
    hasXray: hasXray !== null,
    urgency: urgency !== null,
  };
  const filled: Record<FieldId, boolean> = { ...stated, fullName: fullName.trim() !== "", country: country !== "", treatmentInterest: treatmentInterest.trim() !== "" };
  const willApply = (id: FieldId) => stated[id] && filled[id] && selected[id];
  const canApply = (Object.keys(selected) as FieldId[]).some(willApply);
  const locked = isPending || applied || run.runId === null;

  const apply = () => {
    if (run.runId === null) return;
    const input: ApplyCopilotExtractionInput = {
      runId: run.runId,
      leadId: lead.id,
      ...(willApply("fullName") ? { fullName } : {}),
      ...(willApply("country") ? { country } : {}),
      ...(willApply("contactLang") && contactLang ? { contactLang } : {}),
      ...(willApply("treatmentInterest") ? { treatmentInterest } : {}),
      ...(willApply("services") ? { serviceIds: newServices.map((service) => service.id) } : {}),
      ...(willApply("hasXray") && hasXray !== null ? { hasXray } : {}),
      ...(willApply("urgency") && urgency ? { urgency } : {}),
    };
    setError(null);
    startTransition(async () => {
      const result = await applyCopilotExtractionAction(input);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setApplied(true);
      router.refresh();
    });
  };

  const field = (id: FieldId, control: ReactNode) => (
    <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1.5">
      <input
        type="checkbox"
        aria-label={t("review.include", { field: t(`fields.${id}`) })}
        checked={willApply(id)}
        disabled={locked || !stated[id] || !filled[id]}
        onChange={(e) => setSelected((current) => ({ ...current, [id]: e.target.checked }))}
        className="mt-0.5 h-4 w-4 accent-navy-800"
      />
      <span className={LABEL}>{t(`fields.${id}`)}</span>
      <div className="col-start-2 min-w-0">{stated[id] ? control : <p className="m-0 py-2 text-sm italic text-slate-500 dark:text-muted-foreground">{t("review.notStated")}</p>}</div>
    </div>
  );

  return (
    <section className={CARD}>
      <h3 className="m-0 text-base font-bold text-slate-900 dark:text-foreground">{t("review.title")}</h3>
      <p dir="auto" className="m-0 mt-1 text-start text-sm text-slate-600 dark:text-muted-foreground">
        {extraction.summary}
      </p>
      {run.redactionCount > 0 ? <p className="m-0 mt-1 text-xs text-slate-500 dark:text-muted-foreground">{t("review.redacted", { count: run.redactionCount })}</p> : null}

      <div className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        {field("fullName", <input dir="auto" aria-label={t("fields.fullName")} value={fullName} maxLength={120} disabled={locked} onChange={(e) => setFullName(e.target.value)} className={INPUT} />)}
        {field(
          "country",
          <>
            <select
              aria-label={t("fields.country")}
              value={country}
              disabled={locked}
              onChange={(e) => {
                setCountry(e.target.value);
                setSelected((current) => ({ ...current, country: e.target.value !== "" }));
              }}
              className={INPUT}
            >
              <option value="">{t("review.chooseCountry")}</option>
              {COUNTRY_OPTIONS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            {country === "" ? <p className="m-0 mt-1 text-xs text-slate-500 dark:text-muted-foreground">{t("review.countryAsWritten", { country: extraction.patient.country ?? "" })}</p> : null}
          </>,
        )}
        {field("treatmentInterest", <input dir="auto" aria-label={t("fields.treatmentInterest")} value={treatmentInterest} maxLength={500} disabled={locked} onChange={(e) => setTreatmentInterest(e.target.value)} className={INPUT} />)}
        {field(
          "services",
          <p className="m-0 flex flex-wrap gap-1.5 py-1">
            {newServices.map((service) => (
              <span key={service.id} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-foreground">
                {locale === "tr" && service.nameTr ? service.nameTr : service.nameEn}
              </span>
            ))}
          </p>,
        )}
        {field(
          "contactLang",
          <select aria-label={t("fields.contactLang")} value={contactLang ?? ""} disabled={locked} onChange={(e) => setContactLang(COPILOT_LANGUAGES.find((value) => value === e.target.value) ?? null)} className={INPUT}>
            {COPILOT_LANGUAGES.map((value) => (
              <option key={value} value={value}>
                {t(`languages.${value}`)}
              </option>
            ))}
          </select>,
        )}
        {field(
          "hasXray",
          <select aria-label={t("fields.hasXray")} value={String(hasXray)} disabled={locked} onChange={(e) => setHasXray(e.target.value === "true")} className={INPUT}>
            <option value="true">{t("review.yes")}</option>
            <option value="false">{t("review.no")}</option>
          </select>,
        )}
        {field(
          "urgency",
          <select aria-label={t("fields.urgency")} value={urgency ?? ""} disabled={locked} onChange={(e) => setUrgency(URGENCY_VALUES.find((value) => value === e.target.value) ?? null)} className={INPUT}>
            {URGENCY_VALUES.map((value) => (
              <option key={value} value={value}>
                {t(`urgency.${value}`)}
              </option>
            ))}
          </select>,
        )}
      </div>

      {extraction.missingMedia.length > 0 ? (
        <p className="m-0 mt-5 text-sm text-slate-600 dark:text-muted-foreground">{t("review.missingMedia", { media: extraction.missingMedia.map((kind) => t(`media.${kind}`)).join(", ") })}</p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={apply} disabled={locked || !canApply} className={PRIMARY_BUTTON}>
          {isPending ? t("review.applying") : t("review.apply")}
        </button>
        {applied ? (
          <span role="status" className="text-xs font-semibold text-emerald-600">
            {t("review.applied")}
          </span>
        ) : null}
        {run.runId === null ? <span className="text-xs text-slate-500 dark:text-muted-foreground">{t("review.simulatedLocked")}</span> : null}
        {error ? (
          <span role="alert" className="text-xs font-medium text-red-600">
            {error}
          </span>
        ) : null}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------- draft + sources */

function DraftReply({ run, isAdmin }: { run: CopilotRunDto; isAdmin: boolean }) {
  const t = useTranslations("Copilot");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const needsAcknowledgement = run.bannedPhrases.length > 0;

  const copy = () => {
    if (!run.draftReply) return;
    setCopyFailed(false);
    navigator.clipboard.writeText(run.draftReply).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      },
      () => setCopyFailed(true),
    );
  };

  return (
    <section className={CARD}>
      <h3 className="m-0 text-base font-bold text-slate-900 dark:text-foreground">{t("draft.title")}</h3>
      <p className="m-0 mt-1 text-sm text-slate-600 dark:text-muted-foreground">{t("draft.hint")}</p>

      <div className="mt-4 flex flex-col gap-3">
        {run.strippedPrices.length > 0 ? <Notice tone="warning">{t("draft.strippedPrices", { count: run.strippedPrices.length, prices: run.strippedPrices.join(", ") })}</Notice> : null}
        {needsAcknowledgement ? (
          <Notice tone="warning">
            <p className="m-0">{t("draft.bannedPhrases", { phrases: run.bannedPhrases.join(", ") })}</p>
            <label className="mt-2 flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="h-4 w-4 accent-navy-800" />
              {t("draft.acknowledge")}
            </label>
          </Notice>
        ) : null}

        {run.draftReply ? (
          <>
            <div dir="auto" data-testid="copilot-draft" className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-start text-sm leading-relaxed text-navy-800">
              {run.draftReply}
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={copy} disabled={needsAcknowledgement && !acknowledged} className={PRIMARY_BUTTON}>
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copied ? t("draft.copied") : t("draft.copy")}
              </button>
              {copyFailed ? (
                <span role="alert" className="text-xs font-medium text-red-600">
                  {t("draft.copyFailed")}
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <p className="m-0 text-sm text-slate-600 dark:text-muted-foreground">{t("draft.nothingLeft")}</p>
        )}
      </div>

      <h4 className={`${LABEL} m-0 mt-6`}>{t("sources.title")}</h4>
      {run.sources.length === 0 ? (
        <p className="m-0 mt-2 text-sm text-slate-500 dark:text-muted-foreground">{t("sources.none")}</p>
      ) : (
        <ul className="m-0 mt-2 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
          {run.sources.map((source) => (
            <SourceCard key={source.id} source={source} linkable={isAdmin && !run.simulated} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SourceCard({ source, linkable }: { source: CopilotSourceDto; linkable: boolean }) {
  const t = useTranslations("Copilot");
  const format = useFormatter();
  return (
    <li className="rounded-xl border border-slate-200 px-4 py-3 dark:border-border">
      <div className="flex items-start justify-between gap-3">
        <p dir="auto" className="m-0 text-start text-sm font-semibold text-slate-900 dark:text-foreground">
          {/* The services screen is the only source with its own admin page. */}
          {linkable && source.sourceKind === "SERVICE" ? (
            <Link href="/definitions/services" className="underline-offset-2 hover:underline">
              {source.title}
            </Link>
          ) : (
            source.title
          )}
        </p>
        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">{t(`sources.kinds.${source.sourceKind}`)}</span>
      </div>
      {source.priceMinor !== null && source.currency ? (
        <p className="m-0 mt-1 text-sm font-bold text-navy-800 dark:text-foreground">{format.number(source.priceMinor / 100, { style: "currency", currency: source.currency })}</p>
      ) : null}
      {source.snippet ? (
        <p dir="auto" className="m-0 mt-1 whitespace-pre-line text-start text-xs text-slate-500 dark:text-muted-foreground">
          {source.snippet}
        </p>
      ) : null}
    </li>
  );
}
