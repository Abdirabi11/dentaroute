import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getActiveServices, getActiveSources, getActiveStages, getActiveTeams } from "@/lib/services/definitions";
import { getAssignableAgents } from "@/app/actions/leads";
import { copilotInputCap } from "@/lib/validation/copilot";
import { LeadCreateForm } from "./LeadCreateForm";

export const dynamic = "force-dynamic";

export default async function CreateLeadPage() {
  const t = await getTranslations("Leads");
  const sessionUser = await requireSessionUser();

  const [stages, sources, teams, services, agents] = await Promise.all([
    getActiveStages(sessionUser.clinicId),
    getActiveSources(sessionUser.clinicId),
    getActiveTeams(sessionUser.clinicId),
    getActiveServices(sessionUser.clinicId),
    getAssignableAgents(),
  ]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("title")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("create.pageTitle")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("create.pageDescription")}</p>
      </div>
      <LeadCreateForm
        stages={stages}
        sources={sources}
        teams={teams}
        services={services}
        agents={agents}
        currentUserId={sessionUser.id}
        copilotMaxChars={copilotInputCap(sessionUser.clinicId)}
      />
    </main>
  );
}
