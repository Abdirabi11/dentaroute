"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { getData as getCountryData } from "country-list";
import { updateLeadInfo, type LeadDetailDto } from "@/app/actions/leads";
import { updateLeadInfoSchema, type UpdateLeadInfoFormInput, type UpdateLeadInfoInput } from "@/lib/validation/crm";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";

const GENDER_VALUES = [
  { value: "", key: "preferNotToSay" },
  { value: "MALE", key: "male" },
  { value: "FEMALE", key: "female" },
  { value: "OTHER", key: "other" },
  { value: "UNDISCLOSED", key: "undisclosed" },
] as const;

// Same free-text country *name* convention as LeadCreateForm.tsx and
// components/offer/PatientForm.tsx (guarded — not imported from there).
const COUNTRY_OPTIONS = getCountryData()
  .map((c) => c.name)
  .sort((a, b) => a.localeCompare(b));

export function LeadInfoTab({ lead }: { lead: LeadDetailDto }) {
  const t = useTranslations("Leads.infoTab");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UpdateLeadInfoFormInput, unknown, UpdateLeadInfoInput>({
    resolver: zodResolver(updateLeadInfoSchema),
    defaultValues: {
      id: lead.id,
      fullName: lead.fullName ?? "",
      email: lead.email ?? "",
      gender: lead.gender ?? "",
      contactLang: lead.contactLang ?? "",
      country: lead.country ?? "",
      // `lead.operationDate` is a full ISO instant (see app/actions/leads.ts's
      // `toLeadDetailDto`); `<input type="date">` wants just the date part.
      operationDate: lead.operationDate ? lead.operationDate.slice(0, 10) : "",
    },
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    setSaved(false);
    void (async () => {
      const result = await updateLeadInfo(values);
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
        <label htmlFor="infoFullName" className={FIELD_LABEL}>
          {t("fullName")}
        </label>
        <input id="infoFullName" {...register("fullName")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.fullName ? <p className={FIELD_ERROR}>{errors.fullName.message}</p> : null}
      </div>

      <div>
        <label htmlFor="infoEmail" className={FIELD_LABEL}>
          {t("email")}
        </label>
        <input id="infoEmail" type="email" {...register("email")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.email ? <p className={FIELD_ERROR}>{errors.email.message}</p> : null}
      </div>

      <div>
        <label htmlFor="infoGender" className={FIELD_LABEL}>
          {t("gender")}
        </label>
        <select id="infoGender" {...register("gender")} disabled={isSubmitting} className={FIELD_INPUT}>
          {GENDER_VALUES.map((option) => (
            <option key={option.value} value={option.value}>
              {t(`genderOptions.${option.key}`)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="infoContactLang" className={FIELD_LABEL}>
          {t("contactLanguage")}
        </label>
        <input
          id="infoContactLang"
          {...register("contactLang")}
          placeholder={t("contactLanguagePlaceholder")}
          disabled={isSubmitting}
          className={FIELD_INPUT}
        />
      </div>

      <div>
        <label htmlFor="infoCountry" className={FIELD_LABEL}>
          {t("country")}
        </label>
        <select id="infoCountry" {...register("country")} disabled={isSubmitting} className={FIELD_INPUT}>
          <option value="">{t("selectCountry")}</option>
          {COUNTRY_OPTIONS.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="infoOperationDate" className={FIELD_LABEL}>
          {t("operationDate")}
        </label>
        <input id="infoOperationDate" type="date" {...register("operationDate")} disabled={isSubmitting} className={FIELD_INPUT} />
        {errors.operationDate ? <p className={FIELD_ERROR}>{errors.operationDate.message}</p> : null}
      </div>

      <div className="flex items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? t("saving") : t("save")}
        </button>
        {saved ? <span className="text-xs font-semibold text-emerald-600">{t("saved")}</span> : null}
        {serverError ? <span className="text-xs font-medium text-red-600">{serverError}</span> : null}
      </div>
    </form>
  );
}
