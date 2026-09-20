import { getTranslations } from "next-intl/server";
import { getCountrySettings } from "@/app/actions/definitions";
import { CountriesTable } from "./CountriesTable";

export const dynamic = "force-dynamic";

export default async function CountriesPage() {
  const [countrySettings, t] = await Promise.all([getCountrySettings(), getTranslations("Definitions")]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.countries")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.countries")}</p>
      </div>
      <CountriesTable data={countrySettings} />
    </div>
  );
}
