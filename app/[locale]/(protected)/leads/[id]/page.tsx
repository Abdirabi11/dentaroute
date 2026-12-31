import { notFound } from "next/navigation";
import { requireSessionUser } from "@/lib/session";
import { getActiveServices, getActiveSources, getActiveStages, getActiveTags, getActiveTeams } from "@/lib/services/definitions";
import { getAssignableAgents, getClinicTimezone, getLeadById } from "@/app/actions/leads";
import { getLeadTasks } from "@/app/actions/tasks";
import { getPatientById, listPatientMedicalAnswers } from "@/app/actions/patients";
import { listOperationsForPatient } from "@/app/actions/operations";
import { listPatientMedia } from "@/app/actions/media";
import { listPatientDocuments } from "@/app/actions/documents";
import { listPatientConversations } from "@/app/actions/messages";
import { copilotInputCap } from "@/lib/validation/copilot";
import { LeadWorkspace } from "@/components/leads/LeadWorkspace";

export const dynamic = "force-dynamic";

interface LeadDetailPageProps {
  params: Promise<{ id: string }>;
}

/**
 * The single lead page — first contact through medical details, offers and
 * travel. Every lead has a patient record behind it (provisioned silently
 * by `getLeadById` if missing), so the medical, files and travel tabs are
 * always available; there is no conversion step. `getPatientById` (not the
 * raw service) so opening a lead writes the patient record's `VIEWED` audit.
 */
export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { id } = await params;
  const sessionUser = await requireSessionUser();

  const lead = await getLeadById(id);
  if (!lead?.patient) notFound();
  const patientId = lead.patient.id;

  const recordResult = await getPatientById({ patientId });
  if ("error" in recordResult) notFound();

  const [stages, sources, teams, services, tags, agents, tasks, clinicTimezone, medicalAnswers, operations, media, documents, conversations] =
    await Promise.all([
      getActiveStages(sessionUser.clinicId),
      getActiveSources(sessionUser.clinicId),
      getActiveTeams(sessionUser.clinicId),
      getActiveServices(sessionUser.clinicId),
      getActiveTags(sessionUser.clinicId),
      getAssignableAgents(),
      getLeadTasks(id),
      getClinicTimezone(),
      listPatientMedicalAnswers(patientId),
      listOperationsForPatient(patientId),
      listPatientMedia(patientId),
      listPatientDocuments(patientId),
      listPatientConversations(patientId),
    ]);

  return (
    <LeadWorkspace
      lead={lead}
      record={recordResult.data}
      stages={stages.map((stage) => ({ id: stage.id, label: stage.name, color: stage.color }))}
      sources={sources.map((source) => ({ id: source.id, label: source.name }))}
      teams={teams.map((team) => ({ id: team.id, label: team.name }))}
      agents={agents.map((agent) => ({ id: agent.id, label: agent.name }))}
      services={services.map((service) => ({ id: service.id, nameEn: service.nameEn, nameTr: service.nameTr }))}
      tags={tags.map((tag) => ({ id: tag.id, label: tag.label, color: tag.color }))}
      tasks={tasks}
      medicalAnswers={medicalAnswers}
      operations={operations}
      media={media}
      documents={documents}
      conversations={conversations}
      currentUserId={sessionUser.id}
      isAdmin={sessionUser.role === "ADMIN"}
      copilotMaxChars={copilotInputCap(sessionUser.clinicId)}
      clinicTimezone={clinicTimezone}
      now={new Date().toISOString()}
    />
  );
}
