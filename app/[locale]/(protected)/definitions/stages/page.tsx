import { getTranslations } from "next-intl/server";
import { getStages } from "@/app/actions/definitions";
import { StagesTable } from "./StagesTable";

export const dynamic = "force-dynamic";

export default async function StagesPage() {
  const [stages, t] = await Promise.all([getStages(), getTranslations("Definitions")]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.stages")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.stages")}</p>
      </div>
      <StagesTable data={stages} />
    </div>
  );
}
