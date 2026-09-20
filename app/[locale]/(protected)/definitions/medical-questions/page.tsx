import { getTranslations } from "next-intl/server";
import { getMedicalQuestions } from "@/app/actions/definitions";
import { MedicalQuestionsTable } from "./MedicalQuestionsTable";

export const dynamic = "force-dynamic";

export default async function MedicalQuestionsPage() {
  const [questions, t] = await Promise.all([getMedicalQuestions(), getTranslations("Definitions")]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.medicalQuestions")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.medicalQuestions")}</p>
      </div>
      <MedicalQuestionsTable data={questions} />
    </div>
  );
}
