"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { updateClinicSettings, type ClinicSettings } from "@/app/actions/settings";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";

/** One entry per key of `UpdateClinicSettingsInput` — Zod's
 * `flatten().fieldErrors` (lib/safe-action.ts) is keyed by the schema's own
 * field names, so this stays in sync with `updateClinicSettingsSchema`
 * (lib/validation/settings-schema.ts) without needing its own type. */
type FieldErrors = Record<string, string[] | undefined>;

interface ClinicSettingsFormProps {
  initialSettings: ClinicSettings;
  /** Determined server-side (app/(protected)/settings/page.tsx, via
   * `getServerSession`) and passed down, rather than read here via
   * `useSession()`. That client hook starts in a "loading" state (no
   * `session` prop was seeded into `SessionProviderWrapper`) on the very
   * first, server-rendered paint — an admin would briefly see their own
   * form as disabled until hydration caught up. A server-determined prop
   * is correct from the first paint, no flash. */
  isAdmin: boolean;
}

/**
 * SAAS-04: `updateClinicSettings` (app/actions/settings.ts) is ADMIN-only —
 * this clinic-wide identity affects every agent's exported offers, not
 * just the person editing it. `isAdmin` drives a UI-level disable here so
 * an AGENT sees exactly what's configured without being invited to change
 * it; the real enforcement is server-side in the action itself, so this
 * check being bypassed client-side still can't mutate anything.
 *
 * `startTransition` + the action's own `revalidatePath("/settings")` is
 * the same refresh pattern already proven in components/admin/UsersTable
 * .tsx and components/history/DeleteTreatmentButton.tsx — no local
 * optimistic state needed beyond the controlled inputs themselves.
 */
export function ClinicSettingsForm({ initialSettings, isAdmin }: ClinicSettingsFormProps) {
  const t = useTranslations("Settings");
  const [name, setName] = useState(initialSettings.name);
  const [agentName, setAgentName] = useState(initialSettings.agentName);
  const [doctorName, setDoctorName] = useState(initialSettings.doctorName ?? "");
  const [brandColor, setBrandColor] = useState(initialSettings.brandColor ?? "");
  const [logoUrl, setLogoUrl] = useState(initialSettings.logoUrl ?? "");

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaved(false);

    startTransition(async () => {
      const result = await updateClinicSettings({ name, agentName, doctorName, brandColor, logoUrl });
      if ("error" in result) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    });
  };

  return (
    <form onSubmit={handleSubmit} className="mt-7 flex flex-col gap-5">
      {!isAdmin ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
          {t("form.adminOnlyNotice")}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <label htmlFor="clinicName" className={FIELD_LABEL}>
          {t("form.clinicName")}
        </label>
        <input
          id="clinicName"
          type="text"
          required
          disabled={!isAdmin}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={FIELD_INPUT}
        />
        {fieldErrors.name?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.name[0]}</p> : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="agentName" className={FIELD_LABEL}>
          {t("form.agentNameLabel")}
        </label>
        <input
          id="agentName"
          type="text"
          required
          disabled={!isAdmin}
          value={agentName}
          onChange={(e) => setAgentName(e.target.value)}
          className={FIELD_INPUT}
        />
        {fieldErrors.agentName?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.agentName[0]}</p> : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="doctorName" className={FIELD_LABEL}>
          {t("form.doctorNameLabel")}
        </label>
        <input
          id="doctorName"
          type="text"
          placeholder="e.g. A. Whitfield, DDS"
          disabled={!isAdmin}
          value={doctorName}
          onChange={(e) => setDoctorName(e.target.value)}
          className={FIELD_INPUT}
        />
        <span className="text-xs text-slate-400">{t("form.doctorNameHint")}</span>
        {fieldErrors.doctorName?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.doctorName[0]}</p> : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="brandColor" className={FIELD_LABEL}>
          {t("form.brandColor")}
        </label>
        <input
          id="brandColor"
          type="text"
          placeholder="#0B1F3A"
          disabled={!isAdmin}
          value={brandColor}
          onChange={(e) => setBrandColor(e.target.value)}
          className={FIELD_INPUT}
        />
        {fieldErrors.brandColor?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.brandColor[0]}</p> : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="logoUrl" className={FIELD_LABEL}>
          {t("form.logoUrl")}
        </label>
        <input
          id="logoUrl"
          type="text"
          placeholder="https://…"
          disabled={!isAdmin}
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          className={FIELD_INPUT}
        />
        {fieldErrors.logoUrl?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.logoUrl[0]}</p> : null}
      </div>

      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

      {isAdmin ? (
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={isPending}
            className="rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
          >
            {isPending ? t("form.savingButton") : t("form.saveButton")}
          </button>
          {saved ? <span className="text-xs font-semibold text-emerald-600">{t("form.saved")}</span> : null}
        </div>
      ) : null}
    </form>
  );
}
