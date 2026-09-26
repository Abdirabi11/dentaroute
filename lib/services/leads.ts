import type { Gender, Lead, Patient, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { markLeadTouched, startAssignmentClock } from "@/lib/services/sla";
import { parsePhone } from "@/lib/phone";
import { getClinicTodayBoundaries } from "@/lib/datetime";
import { triggerCapiForWonLead } from "@/lib/ingestion/meta-capi";
import { calculateCompleteness, type CompletenessInput } from "@/lib/services/patients";
import type { CreateLeadInput, PatientConversionInput, UpdateLeadInfoInput } from "@/lib/validation/crm";

/** Fires the Meta Conversions API trigger (Task 3.3f) without letting a
 * failure there fail the stage-change/conversion it rides on — a lead's own
 * stage/patient record is the source of truth, and must commit whether or
 * not this side-reporting call succeeds. */
function notifyCapiOfWonLead(clinicId: string, leadId: string): void {
  void triggerCapiForWonLead(clinicId, leadId).catch((err) => {
    console.error(`[meta-capi] failed to trigger for lead ${leadId}:`, err);
  });
}

/**
 * Validates every clinic-scoped reference in a `createLead` input actually
 * belongs to the calling clinic — nothing here trusts an id from the client
 * just because it parsed as a non-empty string. Mirrors the ownership
 * checks `app/actions/treatments.ts`'s `assertCanAccessPlan` already
 * applies to treatment plans; a Lead just has more foreign keys to check.
 */
async function assertReferencesBelongToClinic(
  tx: Prisma.TransactionClient,
  clinicId: string,
  input: Pick<CreateLeadInput, "stageId" | "sourceId" | "teamId" | "assignedToId" | "serviceIds">,
): Promise<void> {
  const [stage, source, team, assignedTo, services] = await Promise.all([
    tx.stage.findUnique({ where: { id: input.stageId }, select: { clinicId: true } }),
    tx.source.findUnique({ where: { id: input.sourceId }, select: { clinicId: true } }),
    input.teamId ? tx.team.findUnique({ where: { id: input.teamId }, select: { clinicId: true } }) : null,
    input.assignedToId
      ? tx.user.findUnique({ where: { id: input.assignedToId }, select: { clinicId: true } })
      : null,
    input.serviceIds.length > 0
      ? tx.service.findMany({ where: { id: { in: input.serviceIds } }, select: { id: true, clinicId: true } })
      : Promise.resolve([]),
  ]);

  if (!stage || stage.clinicId !== clinicId) throw new Error("Stage not found");
  if (!source || source.clinicId !== clinicId) throw new Error("Source not found");
  if (input.teamId && (!team || team.clinicId !== clinicId)) throw new Error("Team not found");
  if (input.assignedToId && (!assignedTo || assignedTo.clinicId !== clinicId)) {
    throw new Error("Assigned user not found");
  }
  if (services.length !== input.serviceIds.length || services.some((s) => s.clinicId !== clinicId)) {
    throw new Error("One or more services not found");
  }
}

/**
 * Creates a Lead and its opening `Activity` row in a single transaction —
 * a Lead that somehow exists with no activity trail at all would be
 * indistinguishable from one whose creation activity failed to write
 * partway through, which this CRM's own history view depends on never
 * happening.
 *
 * `lastActivityAt`/`touchCount` are deliberately left at their column
 * defaults (`null`/`0`) here — unlike `updateLeadStage`, which explicitly
 * bumps both. Capturing a lead is not the same as *contacting* one, and
 * `needsAttention`'s "never contacted" queue depends on that distinction:
 * a freshly created lead should keep showing there until someone actually
 * reaches out, not the instant it's captured.
 */
export async function createLead(clinicId: string, actorId: string, input: CreateLeadInput): Promise<Lead> {
  const parsedPhone = parsePhone(input.phone);

  return prisma.$transaction(async (tx) => {
    await assertReferencesBelongToClinic(tx, clinicId, input);

    const lead = await tx.lead.create({
      data: {
        clinic: { connect: { id: clinicId } },
        fullName: input.fullName || undefined,
        phoneRaw: input.phone,
        phoneE164: parsedPhone.e164,
        phoneCountry: parsedPhone.country,
        phoneInvalid: !parsedPhone.valid,
        email: input.email || undefined,
        country: input.country || undefined,
        gender: input.gender,
        team: input.teamId ? { connect: { id: input.teamId } } : undefined,
        assignedTo: input.assignedToId ? { connect: { id: input.assignedToId } } : undefined,
        source: { connect: { id: input.sourceId } },
        stage: { connect: { id: input.stageId } },
        services: {
          create: input.serviceIds.map((serviceId) => ({
            service: { connect: { id: serviceId } },
          })),
        },
      },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId: lead.id,
        userId: actorId,
        type: "STAGE_CHANGE",
        body: "Lead created",
        meta: { stageId: input.stageId, sourceId: input.sourceId },
      },
    });

    // SLA: assigning someone else starts their first-contact clock; an agent
    // creating a lead for themselves is already in contact with the person.
    if (input.assignedToId) {
      await startAssignmentClock(tx, lead.id, input.assignedToId);
      if (input.assignedToId === actorId) await markLeadTouched(tx, lead.id);
    }

    return lead;
  });
}

/**
 * Moves a lead to a new stage: updates `stageId`, bumps `lastActivityAt` to
 * now, atomically increments `touchCount` (Prisma's `{ increment: 1 }`, not
 * a read-then-write — safe under concurrent updates), and logs a
 * `STAGE_CHANGE` Activity, all in one transaction so the lead row and its
 * own history can never disagree about whether a stage change happened.
 */
/** There's no stable slug/code column on `Stage` (same gap
 * `AWAITING_DECISION_STAGE_NAME_HINT` below already works around), so
 * "entering the offer-sent milestone" is matched by stage name too — the
 * seed data's own "Offer sent — awaiting decision" stage (prisma/seed/
 * crm.ts) contains both hints, which is exactly right: it's the one stage
 * that milestone actually means. */
const OFFER_SENT_STAGE_NAME_HINT = "offer sent";

export async function updateLeadStage(
  clinicId: string,
  actorId: string,
  leadId: string,
  stageId: string,
): Promise<Lead> {
  const { lead, becameWon } = await prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({
      where: { id: leadId },
      select: {
        clinicId: true,
        stageId: true,
        firstContactAt: true,
        offerSentAt: true,
        stage: { select: { kind: true } },
      },
    });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    const stage = await tx.stage.findUnique({ where: { id: stageId }, select: { clinicId: true, kind: true, name: true } });
    if (!stage || stage.clinicId !== clinicId) throw new Error("Stage not found");

    // Agent Speed & Performance Metrics — both are performance-cache
    // timestamps, set at most once (never overwritten once populated), the
    // instant the underlying milestone is first reached.
    const leavingNew = existingLead.stage.kind === "NEW" && stage.kind !== "NEW";
    const enteringOfferSent = stage.name.toLowerCase().includes(OFFER_SENT_STAGE_NAME_HINT);

    const updatedLead = await tx.lead.update({
      where: { id: leadId },
      data: {
        stageId,
        lastActivityAt: new Date(),
        touchCount: { increment: 1 },
        firstContactAt: leavingNew && !existingLead.firstContactAt ? new Date() : undefined,
        offerSentAt: enteringOfferSent && !existingLead.offerSentAt ? new Date() : undefined,
      },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId,
        userId: actorId,
        type: "STAGE_CHANGE",
        meta: { fromStageId: existingLead.stageId, toStageId: stageId },
      },
    });
    await markLeadTouched(tx, leadId);

    // Task 3.3f — only on the transition *into* WON, not every subsequent
    // move between WON-kind stages (a clinic can define more than one, e.g.
    // "Won – Implant"/"Won – Ortho"), so a lead already reported doesn't
    // fire a second Purchase event just for being re-filed.
    return { lead: updatedLead, becameWon: stage.kind === "WON" && existingLead.stage.kind !== "WON" };
  });

  if (becameWon) notifyCapiOfWonLead(clinicId, leadId);

  return lead;
}

/* -------------------------------------------------------------------------
 * needsAttention — the 5 follow-up queues.
 * ---------------------------------------------------------------------- */

/** Fixed per the plan's own "> 7 days" wording, independent of whatever
 * `staleAfterDays` the "awaiting decision" stage happens to be seeded
 * with — these are two different levers: `Stage.staleAfterDays` tunes the
 * generic `goingCold` queue below; this constant is specific to the
 * awaiting-decision checkpoint. */
const AWAITING_DECISION_STALE_DAYS = 7;

/** How many days ahead "upcoming" looks for a scheduled operation. */
const UPCOMING_OPERATION_WINDOW_DAYS = 14;

/** There's no stable slug/code column on `Stage` (prisma/schema.prisma has
 * only `name`/`kind`), so this queue is matched by stage name — fragile if
 * a clinic renames it, but there's no other handle available today. A
 * future `Stage.code` column would remove this. */
const AWAITING_DECISION_STAGE_NAME_HINT = "awaiting decision";

const DAY_MS = 24 * 60 * 60 * 1000;

const PREVIEW_TAKE = 5;

const ATTENTION_PREVIEW_SELECT = {
  id: true,
  fullName: true,
  phoneRaw: true,
  lastActivityAt: true,
  createdAt: true,
  operationDate: true,
  stage: { select: { name: true } },
} as const;

export type LeadAttentionPreviewRow = Prisma.LeadGetPayload<{ select: typeof ATTENTION_PREVIEW_SELECT }>;

export interface NeedsAttentionBucket {
  /** The full matching total — not `preview.length`, which is capped at
   * `PREVIEW_TAKE`. The dashboard's "View All" link is how a caller sees
   * the rest. */
  count: number;
  preview: LeadAttentionPreviewRow[];
}

/** Phase 2 Task 16 — the two new Task-based buckets preview *tasks*, not
 * leads, so they need their own row shape (title/type/dueAt instead of a
 * lead's own fullName/phoneRaw/stage) — kept as a distinct type rather than
 * shoehorned into `LeadAttentionPreviewRow`, same "don't force an
 * unrelated shape through one generic" reasoning as everywhere else in
 * this file. `leadId`/`leadFullName`/`leadPhoneRaw` are guaranteed present
 * at runtime (both queries below filter `leadId: { not: null }` — this
 * dashboard has nowhere to link a leadless task to), even though Prisma's
 * own generated type for a nullable relation can't express that. */
export interface TaskAttentionPreviewRow {
  id: string;
  title: string;
  type: string;
  dueAt: Date;
  leadId: string;
  leadFullName: string | null;
  leadPhoneRaw: string;
}

export interface TaskAttentionBucket {
  count: number;
  preview: TaskAttentionPreviewRow[];
}

export interface NeedsAttentionQueues {
  neverContacted: NeedsAttentionBucket;
  goingCold: NeedsAttentionBucket;
  awaitingDecision: NeedsAttentionBucket;
  upcomingOperations: NeedsAttentionBucket;
  needsCleanup: NeedsAttentionBucket;
  /** Task 3.3d — `urgency: "as_soon_as_possible"` + `hasXray: true` +
   * still in a `NEW`-kind stage: an ad lead ready to quote today. */
  priorityLeads: NeedsAttentionBucket;
  tasksDueToday: TaskAttentionBucket;
  tasksOverdue: TaskAttentionBucket;
}

interface GoingColdCandidate {
  stage: { staleAfterDays: number | null };
  lastActivityAt: Date | null;
  createdAt: Date;
}

/**
 * Shared between `needsAttention`'s own `goingCold` bucket and
 * `listLeads`'s `goingCold` filter (see that function's own note) —
 * `Stage.staleAfterDays` is per-row via a *joined* Stage, so this can't be
 * expressed as a single static Prisma `where`; both call sites fetch the
 * same ACTIVE-stage-with-a-threshold candidates and post-filter/sort here
 * instead of duplicating the logic.
 *
 * Sorted by how far *past* each lead's own threshold it is (not raw
 * days-since): a lead 5 days over a 2-day threshold is more overdue than
 * one 10 days into a 30-day one, even though its raw days-since is smaller.
 */
function filterGoingCold<T extends GoingColdCandidate>(candidates: T[], now: Date): T[] {
  return candidates
    .map((lead) => {
      const reference = lead.lastActivityAt ?? lead.createdAt;
      const daysSince = (now.getTime() - reference.getTime()) / DAY_MS;
      const excessDays = lead.stage.staleAfterDays == null ? null : daysSince - lead.stage.staleAfterDays;
      return { lead, excessDays };
    })
    .filter((entry): entry is { lead: T; excessDays: number } => entry.excessDays != null && entry.excessDays >= 0)
    .sort((a, b) => b.excessDays - a.excessDays)
    .map((entry) => entry.lead);
}

/** Narrows any row shaped like the `goingCold` candidate query (which
 * needs an extra `stage.staleAfterDays` beyond the standard preview
 * select) back down to the plain `LeadAttentionPreviewRow` shape. */
function toAttentionPreviewRow(row: {
  id: string;
  fullName: string | null;
  phoneRaw: string;
  lastActivityAt: Date | null;
  createdAt: Date;
  operationDate: Date | null;
  stage: { name: string };
}): LeadAttentionPreviewRow {
  return {
    id: row.id,
    fullName: row.fullName,
    phoneRaw: row.phoneRaw,
    lastActivityAt: row.lastActivityAt,
    createdAt: row.createdAt,
    operationDate: row.operationDate,
    stage: { name: row.stage.name },
  };
}

/**
 * Eight independent follow-up queues for a clinic's CRM dashboard (six
 * Lead-based, plus Phase 2 Task 16's two Task-based ones). Each returns a
 * `count` (the full matching total) and a `preview` (the top-5 most urgent
 * rows) — the full row set for any bucket is what `listLeads`'s own
 * matching filter (`neverContacted`/`goingCold`/`awaitingDecision`/
 * `opDateRange`/`needsCleanup`) or `listTasks`'s (`dueToday`/`overdue`) is
 * for, via the dashboard's "View All" link. `scope` is applied the same
 * way `listLeads`/`listTasks` already apply it: when `viewAll` is false,
 * every bucket is restricted to the caller's own assigned leads/tasks.
 * `clinicTimezone` is only needed for `tasksDueToday`'s day-boundary math
 * (`getClinicTodayBoundaries`) — every other bucket's timing is either a
 * plain `now` comparison or a fixed multi-day cutoff, neither of which
 * cares which calendar day it currently is anywhere.
 */
export async function needsAttention(clinicId: string, scope: ListLeadsScope, clinicTimezone: string): Promise<NeedsAttentionQueues> {
  const now = new Date();
  const awaitingDecisionCutoff = new Date(now.getTime() - AWAITING_DECISION_STALE_DAYS * DAY_MS);
  const upcomingWindowEnd = new Date(now.getTime() + UPCOMING_OPERATION_WINDOW_DAYS * DAY_MS);
  const scopeWhere: Prisma.LeadWhereInput = scope.viewAll ? {} : { assignedToId: scope.userId };
  const taskScopeWhere: Prisma.TaskWhereInput = scope.viewAll ? {} : { assignedToId: scope.userId };
  const { start: todayStart, end: todayEnd } = getClinicTodayBoundaries(clinicTimezone, now);

  const TASK_ATTENTION_PREVIEW_SELECT = {
    id: true,
    title: true,
    type: true,
    dueAt: true,
    leadId: true,
    lead: { select: { fullName: true, phoneRaw: true } },
  } as const;

  const tasksDueTodayWhere: Prisma.TaskWhereInput = {
    clinicId,
    ...taskScopeWhere,
    status: "OPEN",
    leadId: { not: null },
    dueAt: { gte: todayStart, lt: todayEnd },
  };
  const tasksOverdueWhere: Prisma.TaskWhereInput = {
    clinicId,
    ...taskScopeWhere,
    status: "OPEN",
    leadId: { not: null },
    dueAt: { lt: now },
  };

  const neverContactedWhere: Prisma.LeadWhereInput = {
    clinicId,
    ...scopeWhere,
    lastActivityAt: null,
    stage: { kind: "NEW" },
  };
  const awaitingDecisionWhere: Prisma.LeadWhereInput = {
    clinicId,
    ...scopeWhere,
    stage: { kind: "ACTIVE", name: { contains: AWAITING_DECISION_STAGE_NAME_HINT, mode: "insensitive" } },
    OR: [
      { lastActivityAt: { lte: awaitingDecisionCutoff } },
      { lastActivityAt: null, createdAt: { lte: awaitingDecisionCutoff } },
    ],
  };
  const upcomingOperationsWhere: Prisma.LeadWhereInput = {
    clinicId,
    ...scopeWhere,
    operationDate: { gte: now, lte: upcomingWindowEnd },
    stage: { kind: { notIn: ["LOST", "DISCARDED"] } },
  };
  const needsCleanupWhere: Prisma.LeadWhereInput = { clinicId, ...scopeWhere, phoneInvalid: true };
  const goingColdWhere: Prisma.LeadWhereInput = {
    clinicId,
    ...scopeWhere,
    stage: { kind: "ACTIVE", staleAfterDays: { not: null } },
  };
  // Task 3.3d — ad leads that answered both qualifying questions the way
  // the plan's own acceptance criteria names exactly: ready to quote
  // today, not merely "new." `stage.kind: "NEW"` matters here (unlike
  // `neverContacted`'s own similar check, this one doesn't also require
  // `lastActivityAt: null`) — a priority lead an agent already glanced at
  // but hasn't moved off NEW yet still belongs at the top of the queue.
  const priorityLeadsWhere: Prisma.LeadWhereInput = {
    clinicId,
    ...scopeWhere,
    urgency: "as_soon_as_possible",
    hasXray: true,
    stage: { kind: "NEW" },
  };

  const [
    neverContactedCount,
    neverContactedPreview,
    awaitingDecisionCount,
    awaitingDecisionPreview,
    upcomingOperationsCount,
    upcomingOperationsPreview,
    needsCleanupCount,
    needsCleanupPreview,
    goingColdCandidates,
    priorityLeadsCount,
    priorityLeadsPreview,
    tasksDueTodayCount,
    tasksDueTodayPreview,
    tasksOverdueCount,
    tasksOverduePreview,
  ] = await Promise.all([
    prisma.lead.count({ where: neverContactedWhere }),
    prisma.lead.findMany({ where: neverContactedWhere, orderBy: { createdAt: "asc" }, take: PREVIEW_TAKE, select: ATTENTION_PREVIEW_SELECT }),
    prisma.lead.count({ where: awaitingDecisionWhere }),
    prisma.lead.findMany({
      where: awaitingDecisionWhere,
      orderBy: { lastActivityAt: "asc" },
      take: PREVIEW_TAKE,
      select: ATTENTION_PREVIEW_SELECT,
    }),
    prisma.lead.count({ where: upcomingOperationsWhere }),
    prisma.lead.findMany({
      where: upcomingOperationsWhere,
      orderBy: { operationDate: "asc" },
      take: PREVIEW_TAKE,
      select: ATTENTION_PREVIEW_SELECT,
    }),
    prisma.lead.count({ where: needsCleanupWhere }),
    prisma.lead.findMany({ where: needsCleanupWhere, orderBy: { createdAt: "asc" }, take: PREVIEW_TAKE, select: ATTENTION_PREVIEW_SELECT }),
    prisma.lead.findMany({
      where: goingColdWhere,
      select: {
        id: true,
        fullName: true,
        phoneRaw: true,
        lastActivityAt: true,
        createdAt: true,
        operationDate: true,
        stage: { select: { name: true, staleAfterDays: true } },
      },
    }),
    prisma.lead.count({ where: priorityLeadsWhere }),
    prisma.lead.findMany({ where: priorityLeadsWhere, orderBy: { createdAt: "asc" }, take: PREVIEW_TAKE, select: ATTENTION_PREVIEW_SELECT }),
    prisma.task.count({ where: tasksDueTodayWhere }),
    prisma.task.findMany({
      where: tasksDueTodayWhere,
      orderBy: { dueAt: "asc" },
      take: PREVIEW_TAKE,
      select: TASK_ATTENTION_PREVIEW_SELECT,
    }),
    prisma.task.count({ where: tasksOverdueWhere }),
    prisma.task.findMany({
      where: tasksOverdueWhere,
      orderBy: { dueAt: "asc" },
      take: PREVIEW_TAKE,
      select: TASK_ATTENTION_PREVIEW_SELECT,
    }),
  ]);

  const goingColdFiltered = filterGoingCold(goingColdCandidates, now);

  const toTaskAttentionPreviewRow = (row: {
    id: string;
    title: string;
    type: string;
    dueAt: Date;
    leadId: string | null;
    lead: { fullName: string | null; phoneRaw: string } | null;
  }): TaskAttentionPreviewRow => ({
    id: row.id,
    title: row.title,
    type: row.type,
    dueAt: row.dueAt,
    // Non-null per `tasksDueTodayWhere`/`tasksOverdueWhere`'s own
    // `leadId: { not: null }` filter — see `TaskAttentionPreviewRow`'s own
    // doc comment for why Prisma's generated type can't reflect that.
    leadId: row.leadId as string,
    leadFullName: row.lead?.fullName ?? null,
    leadPhoneRaw: row.lead?.phoneRaw ?? "",
  });

  return {
    neverContacted: { count: neverContactedCount, preview: neverContactedPreview },
    goingCold: {
      count: goingColdFiltered.length,
      preview: goingColdFiltered.slice(0, PREVIEW_TAKE).map(toAttentionPreviewRow),
    },
    awaitingDecision: { count: awaitingDecisionCount, preview: awaitingDecisionPreview },
    upcomingOperations: { count: upcomingOperationsCount, preview: upcomingOperationsPreview },
    needsCleanup: { count: needsCleanupCount, preview: needsCleanupPreview },
    priorityLeads: { count: priorityLeadsCount, preview: priorityLeadsPreview },
    tasksDueToday: { count: tasksDueTodayCount, preview: tasksDueTodayPreview.map(toTaskAttentionPreviewRow) },
    tasksOverdue: { count: tasksOverdueCount, preview: tasksOverduePreview.map(toTaskAttentionPreviewRow) },
  };
}

/* -------------------------------------------------------------------------
 * Create-form support — duplicate phone check and the assignable-agent list.
 * ---------------------------------------------------------------------- */

export interface PhoneDuplicateMatch {
  id: string;
  fullName: string;
}

export interface PhoneDuplicateSummary {
  leads: PhoneDuplicateMatch[];
  patients: PhoneDuplicateMatch[];
}

/**
 * Looks up an already-normalized E.164 number against both `Lead` and
 * `Patient` — a duplicate could already exist as either, since a lead can
 * convert into a patient without the two ever being explicitly linked
 * today. Advisory only: the caller (app/actions/leads.ts's
 * `checkPhoneDuplicate`) never blocks a save on the result, it's purely
 * for the "already exists" warning under the phone field.
 */
export async function checkPhoneDuplicate(clinicId: string, phoneE164: string): Promise<PhoneDuplicateSummary> {
  const [leads, patients] = await Promise.all([
    prisma.lead.findMany({ where: { clinicId, phoneE164 }, select: { id: true, fullName: true } }),
    prisma.patient.findMany({ where: { clinicId, phoneE164 }, select: { id: true, firstName: true, lastName: true } }),
  ]);

  return {
    leads: leads.map((lead) => ({ id: lead.id, fullName: lead.fullName || "Unnamed lead" })),
    patients: patients.map((patient) => ({ id: patient.id, fullName: `${patient.firstName} ${patient.lastName}`.trim() })),
  };
}

export interface AssignableAgent {
  id: string;
  name: string;
}

/** Every clinic member is a valid assignee (not ADMIN-restricted the way
 * app/actions/users.ts's `getUsers()` is — that one exposes role/email/
 * join-date for clinic administration, this one is just "who can a lead be
 * assigned to," which any AGENT creating a lead needs to see). Only
 * `id`/a display name are selected — never email, matching this codebase's
 * existing discipline about not over-exposing user data client-side. */
export function getAssignableAgents(clinicId: string): Promise<AssignableAgent[]> {
  return prisma.user
    .findMany({
      where: { clinicId },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    })
    .then((users) => users.map((user) => ({ id: user.id, name: user.name || user.email || "Unnamed user" })));
}

/* -------------------------------------------------------------------------
 * List / detail reads — deliberately minimal (no stage-change UI, no
 * activity timeline): just enough for the create form's duplicate-check
 * `<Link>` to point somewhere real, and for a "Leads" nav entry to lead
 * somewhere real rather than a dead link. The full pipeline/kanban view is
 * its own future task.
 * ---------------------------------------------------------------------- */

const LEAD_LIST_INCLUDE = {
  stage: { select: { id: true, name: true, color: true } },
  source: { select: { id: true, name: true } },
  assignedTo: { select: { id: true, name: true, email: true } },
  services: { select: { service: { select: { id: true, nameEn: true, nameTr: true } } } },
} as const;

/** Sort orders the leads list supports (`?sort=`); default newest first. */
export type LeadListSort = "created_desc" | "created_asc" | "name_asc" | "name_desc";

const LEAD_LIST_ORDER: Record<LeadListSort, Prisma.LeadOrderByWithRelationInput[]> = {
  created_desc: [{ createdAt: "desc" }],
  created_asc: [{ createdAt: "asc" }],
  // Unnamed leads sort last either way; createdAt breaks ties stably.
  name_asc: [{ fullName: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
  name_desc: [{ fullName: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
};

export interface LeadFilters {
  search?: string;
  dateRange?: { from?: Date; to?: Date };
  opDateRange?: { from?: Date; to?: Date };
  agentId?: string;
  teamId?: string;
  stageId?: string;
  sourceId?: string;
  serviceId?: string;
  tagId?: string;
  needsCleanup?: boolean;
  /** Task 11 — mirrors `needsAttention`'s own bucket definitions exactly,
   * so a dashboard "View All" link reproduces that bucket's *entire*
   * matching set (not an approximation of it) in the paginated list. */
  neverContacted?: boolean;
  awaitingDecision?: boolean;
  goingCold?: boolean;
  /** Task 3.3d — mirrors `needsAttention`'s own `priorityLeads` bucket,
   * same "View All" contract as the three filters above. */
  priorityLeads?: boolean;
}

export interface ListLeadsScope {
  userId: string;
  /** Whether this caller can see every clinic member's leads, not just
   * their own — from `SessionUser.viewAllLeads` (or ADMIN), computed by
   * the caller (app/actions/leads.ts), never taken on faith from a client
   * filter value. */
  viewAll: boolean;
}

export interface ListLeadsParams {
  page: number;
  perPage: number;
  sort?: LeadListSort;
  filters?: LeadFilters;
  scope: ListLeadsScope;
}

export interface ListLeadsResult {
  rows: LeadListRow[];
  total: number;
}

/**
 * Server-side filtered, paginated lead list. `scope` is applied first and
 * is authoritative: when `viewAll` is false, `assignedToId` is forced to
 * `scope.userId` and `filters.agentId` is ignored outright — an AGENT
 * without `viewAllLeads` must never be able to see a colleague's leads
 * just by sending a different `agentId` filter value. Only once `viewAll`
 * is true does `filters.agentId` get to narrow the result further.
 */
export async function listLeads(clinicId: string, params: ListLeadsParams): Promise<ListLeadsResult> {
  const { page, perPage, scope } = params;
  const filters = params.filters ?? {};
  const now = new Date();

  const where: Prisma.LeadWhereInput = { clinicId };
  // Independent `OR` groups (search, and below, `awaitingDecision`'s own
  // fallback-to-createdAt clause) can't both be assigned to `where.OR` —
  // the second would silently overwrite the first. Each gets its own
  // entry in `where.AND` instead, so they combine correctly no matter how
  // many of these filters are active together.
  const andConditions: Prisma.LeadWhereInput[] = [];

  if (!scope.viewAll) {
    where.assignedToId = scope.userId;
  } else if (filters.agentId) {
    where.assignedToId = filters.agentId;
  }

  if (filters.search) {
    const search = filters.search;
    andConditions.push({
      OR: [
        { fullName: { contains: search, mode: "insensitive" } },
        { phoneRaw: { contains: search, mode: "insensitive" } },
        { phoneE164: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  if (filters.dateRange?.from || filters.dateRange?.to) {
    where.createdAt = {
      ...(filters.dateRange.from ? { gte: filters.dateRange.from } : {}),
      ...(filters.dateRange.to ? { lte: filters.dateRange.to } : {}),
    };
  }

  if (filters.opDateRange?.from || filters.opDateRange?.to) {
    where.operationDate = {
      ...(filters.opDateRange.from ? { gte: filters.opDateRange.from } : {}),
      ...(filters.opDateRange.to ? { lte: filters.opDateRange.to } : {}),
    };
  }

  if (filters.teamId) where.teamId = filters.teamId;
  if (filters.stageId) where.stageId = filters.stageId;
  if (filters.sourceId) where.sourceId = filters.sourceId;
  if (filters.serviceId) where.services = { some: { serviceId: filters.serviceId } };
  if (filters.tagId) where.tags = { some: { tagId: filters.tagId } };
  if (filters.needsCleanup) where.phoneInvalid = true;

  // Both static (a fixed cutoff Date, or a plain null/kind check) — safe
  // to fold straight into `where`/`andConditions`, unlike `goingCold`
  // below.
  if (filters.neverContacted) {
    where.lastActivityAt = null;
    andConditions.push({ stage: { kind: "NEW" } });
  }

  if (filters.awaitingDecision) {
    const cutoff = new Date(now.getTime() - AWAITING_DECISION_STALE_DAYS * DAY_MS);
    andConditions.push({ stage: { kind: "ACTIVE", name: { contains: AWAITING_DECISION_STAGE_NAME_HINT, mode: "insensitive" } } });
    andConditions.push({ OR: [{ lastActivityAt: { lte: cutoff } }, { lastActivityAt: null, createdAt: { lte: cutoff } }] });
  }

  if (filters.priorityLeads) {
    where.urgency = "as_soon_as_possible";
    where.hasXray = true;
    andConditions.push({ stage: { kind: "NEW" } });
  }

  if (andConditions.length > 0) {
    where.AND = andConditions;
  }

  if (filters.goingCold) {
    // `Stage.staleAfterDays` is per-row via a joined Stage — not
    // expressible as a single static `where`, so this is the one filter
    // that can't use Prisma's own `skip`/`take` for pagination (see
    // `filterGoingCold`'s own note, shared with `needsAttention`'s
    // identical bucket). Every other scope/filter above still applies —
    // this fetches every ACTIVE-with-a-threshold candidate matching them,
    // then filters/sorts/paginates in memory instead.
    const candidates = await prisma.lead.findMany({
      where: { ...where, stage: { kind: "ACTIVE", staleAfterDays: { not: null } } },
      include: {
        ...LEAD_LIST_INCLUDE,
        stage: { select: { id: true, name: true, color: true, staleAfterDays: true } },
      },
    });

    const filtered = filterGoingCold(candidates, now);
    const total = filtered.length;
    const rows = filtered.slice((page - 1) * perPage, (page - 1) * perPage + perPage);
    return { rows, total };
  }

  const [rows, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: LEAD_LIST_INCLUDE,
      orderBy: LEAD_LIST_ORDER[params.sort ?? "created_desc"],
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.lead.count({ where }),
  ]);

  return { rows, total };
}

export type LeadListRow = Prisma.LeadGetPayload<{ include: typeof LEAD_LIST_INCLUDE }>;

export async function getLeadById(clinicId: string, id: string) {
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      stage: true,
      source: true,
      team: true,
      assignedTo: { select: { id: true, name: true, email: true } },
      services: { include: { service: { include: { catalogItem: true } } } },
      // Phase 2: Lead Tags.
      tags: { include: { tag: true } },
      activities: { orderBy: { createdAt: "desc" } },
      patient: { include: { treatmentPlans: { orderBy: { createdAt: "desc" } } } },
    },
  });
  if (!lead || lead.clinicId !== clinicId) return null;
  return lead;
}

export type LeadDetail = NonNullable<Awaited<ReturnType<typeof getLeadById>>>;

/* -------------------------------------------------------------------------
 * Task 10 — Lead detail mutations. Every one of these follows
 * `updateLeadStage`'s own shape: an explicit ownership check, the field
 * update plus `lastActivityAt`/`touchCount` bump, and an `Activity` row
 * logging what changed — all inside one transaction, for the same reason
 * `updateLeadStage` already is (the lead row and its own history must
 * never be able to disagree about whether a change happened).
 * ---------------------------------------------------------------------- */

/**
 * Adds a free-text note. Unlike `createLead`'s own opening `Activity` (see
 * that function's note on why capturing a lead isn't "contact"), a note is
 * unambiguously a real touch — an agent writing one is exactly the kind of
 * follow-up the "never contacted"/"going cold" queues exist to prompt.
 */
export async function addLeadNote(clinicId: string, actorId: string, leadId: string, body: string): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({ where: { id: leadId }, select: { clinicId: true } });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    const lead = await tx.lead.update({
      where: { id: leadId },
      data: { lastActivityAt: new Date(), touchCount: { increment: 1 } },
    });

    await tx.activity.create({
      data: { clinicId, leadId, userId: actorId, type: "NOTE", body },
    });
    await markLeadTouched(tx, leadId);

    return lead;
  });
}

export async function assignLead(
  clinicId: string,
  actorId: string,
  leadId: string,
  assignedToId: string | undefined,
): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({
      where: { id: leadId },
      select: { clinicId: true, assignedToId: true },
    });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    if (assignedToId) {
      const user = await tx.user.findUnique({ where: { id: assignedToId }, select: { clinicId: true } });
      if (!user || user.clinicId !== clinicId) throw new Error("Assigned user not found");
    }

    const lead = await tx.lead.update({
      where: { id: leadId },
      data: { assignedToId: assignedToId ?? null, lastActivityAt: new Date(), touchCount: { increment: 1 } },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId,
        userId: actorId,
        type: "ASSIGNED",
        meta: { fromAssignedToId: existingLead.assignedToId, toAssignedToId: assignedToId ?? null },
      },
    });
    // A new assignee gets a fresh first-contact window; unassigning stops it.
    if ((assignedToId ?? null) !== existingLead.assignedToId) {
      await startAssignmentClock(tx, leadId, assignedToId ?? null);
    }

    return lead;
  });
}

/** Source is `NOT NULL` on `Lead`, so there's no "clear" — only a switch to
 * another source of the same clinic. Logged like assignment/team changes. */
export async function updateLeadSource(clinicId: string, actorId: string, leadId: string, sourceId: string): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({ where: { id: leadId }, select: { clinicId: true, sourceId: true } });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    const source = await tx.source.findUnique({ where: { id: sourceId }, select: { clinicId: true } });
    if (!source || source.clinicId !== clinicId) throw new Error("Source not found");

    const lead = await tx.lead.update({ where: { id: leadId }, data: { sourceId, lastActivityAt: new Date() } });
    await tx.activity.create({
      data: { clinicId, leadId, userId: actorId, type: "SOURCE_CHANGED", meta: { fromSourceId: existingLead.sourceId, toSourceId: sourceId } },
    });
    return lead;
  });
}

export async function updateLeadTeam(
  clinicId: string,
  actorId: string,
  leadId: string,
  teamId: string | undefined,
): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({ where: { id: leadId }, select: { clinicId: true, teamId: true } });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    if (teamId) {
      const team = await tx.team.findUnique({ where: { id: teamId }, select: { clinicId: true } });
      if (!team || team.clinicId !== clinicId) throw new Error("Team not found");
    }

    const lead = await tx.lead.update({
      where: { id: leadId },
      data: { teamId: teamId ?? null, lastActivityAt: new Date(), touchCount: { increment: 1 } },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId,
        userId: actorId,
        type: "TEAM_CHANGED",
        meta: { fromTeamId: existingLead.teamId, toTeamId: teamId ?? null },
      },
    });

    return lead;
  });
}

/** Plain field edit — the Info tab's own save. Deliberately does *not*
 * bump `lastActivityAt`/`touchCount` or log an `Activity`: fixing a typo
 * in a name/email isn't the kind of "contact" those exist to track, and
 * there's no `ActivityType` that honestly describes it either. */
export async function updateLeadInfo(clinicId: string, leadId: string, input: UpdateLeadInfoInput): Promise<Lead> {
  const existingLead = await prisma.lead.findUnique({ where: { id: leadId }, select: { clinicId: true } });
  if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

  // Every field explicitly set to `null` (never left `undefined`): this is
  // a full-form edit, submitted with every field every time, so a blank
  // field means "clear this" — not "unchanged". `undefined` in a Prisma
  // partial update means "skip this column entirely", which would make a
  // cleared field silently keep its old value instead, the opposite of
  // what the Info tab's save button visibly did.
  return prisma.lead.update({
    where: { id: leadId },
    data: {
      fullName: input.fullName ?? null,
      email: input.email || null,
      gender: input.gender ?? null,
      contactLang: input.contactLang ?? null,
      country: input.country ?? null,
      operationDate: input.operationDate ?? null,
    },
  });
}

async function toggleLeadService(
  clinicId: string,
  actorId: string,
  leadId: string,
  serviceId: string,
  action: "added" | "removed",
): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({ where: { id: leadId }, select: { clinicId: true } });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    const service = await tx.service.findUnique({ where: { id: serviceId }, select: { clinicId: true } });
    if (!service || service.clinicId !== clinicId) throw new Error("Service not found");

    if (action === "added") {
      await tx.leadService.upsert({
        where: { leadId_serviceId: { leadId, serviceId } },
        update: {},
        create: { leadId, serviceId },
      });
    } else {
      await tx.leadService.deleteMany({ where: { leadId, serviceId } });
    }

    const lead = await tx.lead.update({
      where: { id: leadId },
      data: { lastActivityAt: new Date(), touchCount: { increment: 1 } },
    });

    await tx.activity.create({
      data: { clinicId, leadId, userId: actorId, type: "SERVICES_CHANGED", meta: { serviceId, action } },
    });

    return lead;
  });
}

export function addLeadService(clinicId: string, actorId: string, leadId: string, serviceId: string): Promise<Lead> {
  return toggleLeadService(clinicId, actorId, leadId, serviceId, "added");
}

export function removeLeadService(clinicId: string, actorId: string, leadId: string, serviceId: string): Promise<Lead> {
  return toggleLeadService(clinicId, actorId, leadId, serviceId, "removed");
}

/** Phase 2: Lead Tags. Exact same shape as `toggleLeadService` above —
 * ownership-checked `Tag`, upsert/delete the `LeadTag` join row, bump
 * `lastActivityAt`/`touchCount` (attaching/removing a tag is a real touch,
 * same reasoning `toggleLeadService` already applies), and log a
 * `TAG_ADDED`/`TAG_REMOVED` `Activity` — all inside one transaction. */
async function toggleLeadTag(
  clinicId: string,
  actorId: string,
  leadId: string,
  tagId: string,
  action: "added" | "removed",
): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({ where: { id: leadId }, select: { clinicId: true } });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    const tag = await tx.tag.findUnique({ where: { id: tagId }, select: { clinicId: true } });
    if (!tag || tag.clinicId !== clinicId) throw new Error("Tag not found");

    if (action === "added") {
      await tx.leadTag.upsert({
        where: { leadId_tagId: { leadId, tagId } },
        update: {},
        create: { leadId, tagId },
      });
    } else {
      await tx.leadTag.deleteMany({ where: { leadId, tagId } });
    }

    const lead = await tx.lead.update({
      where: { id: leadId },
      data: { lastActivityAt: new Date(), touchCount: { increment: 1 } },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId,
        userId: actorId,
        type: action === "added" ? "TAG_ADDED" : "TAG_REMOVED",
        meta: { tagId },
      },
    });

    return lead;
  });
}

export function addLeadTag(clinicId: string, actorId: string, leadId: string, tagId: string): Promise<Lead> {
  return toggleLeadTag(clinicId, actorId, leadId, tagId, "added");
}

export function removeLeadTag(clinicId: string, actorId: string, leadId: string, tagId: string): Promise<Lead> {
  return toggleLeadTag(clinicId, actorId, leadId, tagId, "removed");
}

/** A single-field read, not routed through app/actions/settings.ts's
 * `getClinicSettings()` — that action's `ClinicSettings` type is a
 * separate, already-established contract for the Settings feature, and
 * extending it just for this one field (needed for
 * lib/datetime.ts's `clinicFormatter`) would be a bigger, less-scoped
 * change than this task calls for. */
export async function getClinicTimezone(clinicId: string): Promise<string> {
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { timezone: true } });
  return clinic.timezone;
}

/* -------------------------------------------------------------------------
 * The Conversion Flow — Match, Link vs Create. A Lead converts into a
 * Patient exactly once (`Lead.patientId`, set here and nowhere else): either
 * a brand-new `Patient` row, or an existing one this Lead turns out to
 * already be the same person as. `findPatientMatches` surfaces candidates
 * for the second case; `convertLead` commits whichever path the agent
 * chooses.
 * ---------------------------------------------------------------------- */

const PATIENT_MATCH_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  phoneE164: true,
  caseId: true,
  age: true,
  gender: true,
  countryOfResidence: true,
  createdAt: true,
} as const;

export type PatientMatchCandidate = Prisma.PatientGetPayload<{ select: typeof PATIENT_MATCH_SELECT }>;

export interface PatientMatches {
  exact: PatientMatchCandidate[];
  fuzzy: PatientMatchCandidate[];
}

/** Case-insensitive, whitespace-normalized Levenshtein distance — a small,
 * dependency-free copy of the same near-duplicate heuristic
 * `components/definitions/text-similarity.ts` already uses for definition
 * labels. Not imported from there: that file is a client-side leaf
 * component's helper, and this service layer shouldn't take a dependency on
 * `components/` for a ~15-line function neither side needs to share. */
function levenshteinDistance(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previousRow = Array.from({ length: b.length + 1 }, (_, j) => j);
  const currentRow = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    currentRow[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1;
      currentRow[j] = Math.min(currentRow[j - 1] + 1, previousRow[j] + 1, previousRow[j - 1] + substitutionCost);
    }
    previousRow = [...currentRow];
  }

  return previousRow[b.length];
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Same 20%-of-the-longer-string threshold as `findSimilarLabel` — close
 * enough to catch a typo'd or reordered name without flagging genuinely
 * different short names against each other. */
const FUZZY_NAME_MATCH_RATIO = 0.2;
const MAX_FUZZY_MATCHES = 5;

/** The subset of a Lead's identity `findPatientMatches`'s matching logic
 * actually needs — factored out so Phase 2's importer (Task 20) can run the
 * same matching engine against a raw external payload, which has no
 * internal Lead row to look up yet. */
export interface PatientMatchAttributes {
  fullName: string | null;
  email: string | null;
  phoneE164: string | null;
}

/**
 * Finds candidate `Patient` rows the given attributes might already be.
 * `exact` is an OR of phone (E.164) and email (case-insensitive) equality,
 * either of which alone is a strong enough signal to surface as a
 * near-certain match. `fuzzy` is a name-only fallback (Levenshtein distance,
 * in-memory — `Patient.fullName` doesn't exist as a single indexable
 * column, and per-clinic patient counts are small enough that fetching
 * every non-exact row and scoring it here is the same "in-memory fetch +
 * filter" precedent `filterGoingCold` already established), scoped to
 * whatever didn't already match exactly so the same patient never appears
 * in both lists.
 */
export async function findPatientMatchesForAttributes(
  clinicId: string,
  attributes: PatientMatchAttributes,
): Promise<PatientMatches> {
  const exactConditions: Prisma.PatientWhereInput[] = [];
  if (attributes.phoneE164) exactConditions.push({ phoneE164: attributes.phoneE164 });
  if (attributes.email) exactConditions.push({ email: { equals: attributes.email, mode: "insensitive" } });

  const exact =
    exactConditions.length > 0
      ? await prisma.patient.findMany({
          where: { clinicId, deletedAt: null, OR: exactConditions },
          select: PATIENT_MATCH_SELECT,
        })
      : [];
  const exactIds = new Set(exact.map((patient) => patient.id));

  let fuzzy: PatientMatchCandidate[] = [];
  const needle = attributes.fullName ? normalizeName(attributes.fullName) : "";
  if (needle) {
    const candidates = await prisma.patient.findMany({
      where: { clinicId, deletedAt: null, id: { notIn: [...exactIds] } },
      select: PATIENT_MATCH_SELECT,
    });

    fuzzy = candidates
      .map((patient) => {
        const haystack = normalizeName(`${patient.firstName} ${patient.lastName}`);
        const distance = levenshteinDistance(needle, haystack);
        const threshold = Math.max(1, Math.floor(Math.max(needle.length, haystack.length) * FUZZY_NAME_MATCH_RATIO));
        return { patient, distance, isMatch: distance <= threshold };
      })
      .filter((entry) => entry.isMatch)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_FUZZY_MATCHES)
      .map((entry) => entry.patient);
  }

  return { exact, fuzzy };
}

/**
 * Finds candidate `Patient` rows this Lead might already be — the first
 * step of conversion, before an agent chooses CREATE or LINK. Thin wrapper
 * over `findPatientMatchesForAttributes`; see that function for the actual
 * matching rules.
 */
export async function findPatientMatches(clinicId: string, leadId: string): Promise<PatientMatches> {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { clinicId: true, fullName: true, email: true, phoneE164: true },
  });
  if (!lead || lead.clinicId !== clinicId) throw new Error("Lead not found");

  return findPatientMatchesForAttributes(clinicId, {
    fullName: lead.fullName,
    email: lead.email,
    phoneE164: lead.phoneE164,
  });
}

/** Discriminated by `mode`, mirroring `lib/validation/crm.ts`'s
 * `convertLeadSchema` exactly — CREATE makes a brand-new `Patient`; LINK
 * attaches an existing one, optionally applying a subset of the Lead's
 * fields onto it first (`applyUpdates` is a genuine partial: an omitted key
 * means "leave this column alone", not "clear it" — unlike
 * `updateLeadInfo`'s full-form-resubmission semantics above). */
export type ConvertLeadTarget =
  | { mode: "CREATE"; patientInput: PatientConversionInput }
  | { mode: "LINK"; patientId: string; applyUpdates?: Partial<PatientConversionInput> };

function patientUpdateData(input: Partial<PatientConversionInput>): Prisma.PatientUpdateInput {
  return {
    firstName: input.firstName,
    lastName: input.lastName,
    email: input.email || undefined,
    phone: input.phone || undefined,
    caseId: input.caseId || undefined,
    age: input.age,
    gender: input.gender as Gender | undefined,
    countryOfResidence: input.countryOfResidence || undefined,
  };
}

/**
 * Commits the conversion an agent chose after reviewing `findPatientMatches`
 * — CREATE and LINK both, in the same transaction, end with: the Lead's
 * `patientId` set, its stage moved to the clinic's WON-kind stage, and a
 * `CONVERTED`/`LINKED_EXISTING_PATIENT` Activity logged. A Lead can only be
 * converted once — `lead.patientId` already being set fails the whole
 * transaction rather than silently re-linking or re-creating.
 */
export async function convertLead(
  clinicId: string,
  actorId: string,
  leadId: string,
  target: ConvertLeadTarget,
): Promise<{ patientId: string }> {
  const result = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({
      where: { id: leadId },
      select: { clinicId: true, patientId: true, firstContactAt: true, stage: { select: { kind: true } } },
    });
    if (!lead || lead.clinicId !== clinicId) throw new Error("Lead not found");
    if (lead.patientId) throw new Error("This lead has already been converted");

    // Agent Speed & Performance Metrics — this bypasses `updateLeadStage`
    // (it moves the lead straight to WON, not through `updateLeadStage`'s
    // own stageId param), so a lead converted directly out of NEW needs the
    // same guarded `firstContactAt` backfill that function already does.
    const leavingNew = lead.stage.kind === "NEW";

    // The clinic's "primary" WON-kind stage — a clinic can define more than
    // one (e.g. "Won – Implant", "Won – Ortho"), and nothing in this task's
    // spec asks the agent to choose between them, so the lowest `sortOrder`
    // one is used deterministically.
    const wonStage = await tx.stage.findFirst({
      where: { clinicId, kind: "WON", isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    });
    if (!wonStage) throw new Error("No active WON-kind stage is configured for this clinic");

    let patient: Patient;
    if (target.mode === "CREATE") {
      const parsedPhone = target.patientInput.phone ? parsePhone(target.patientInput.phone) : null;
      // Task 3.1's own completeness score. Fields this conversion form
      // never collects (birthDate/countryCode/passportNo) simply score 0
      // here, same as any freshly-created patient scores 0 for a field
      // nobody has filled in yet; `hasMedicalAnswers` is always `false` —
      // a `MedicalAnswer` can't reference a `Patient` row that didn't
      // exist a moment ago.
      const completenessInput: CompletenessInput = {
        firstName: target.patientInput.firstName,
        lastName: target.patientInput.lastName,
        email: target.patientInput.email || null,
        phoneE164: parsedPhone?.e164 ?? null,
        phoneInvalid: parsedPhone ? !parsedPhone.valid : false,
        birthDate: null,
        countryCode: null,
        passportNo: null,
      };
      patient = await tx.patient.create({
        data: {
          clinicId,
          firstName: target.patientInput.firstName,
          lastName: target.patientInput.lastName,
          email: target.patientInput.email || undefined,
          phone: target.patientInput.phone || undefined,
          phoneRaw: target.patientInput.phone || "",
          phoneE164: parsedPhone?.e164 ?? undefined,
          phoneInvalid: parsedPhone ? !parsedPhone.valid : false,
          caseId: target.patientInput.caseId || undefined,
          age: target.patientInput.age,
          gender: target.patientInput.gender as Gender | undefined,
          countryOfResidence: target.patientInput.countryOfResidence || undefined,
          completeness: calculateCompleteness(completenessInput, false),
        },
      });
    } else {
      const existingPatient = await tx.patient.findUnique({ where: { id: target.patientId } });
      if (!existingPatient || existingPatient.clinicId !== clinicId || existingPatient.deletedAt) {
        throw new Error("Patient not found");
      }

      if (target.applyUpdates) {
        // Same "merged existing+incoming view, not a stale pre-update
        // snapshot" discipline `updatePatient` (lib/services/patients.ts)
        // already establishes — a field `applyUpdates` doesn't touch
        // (birthDate/countryCode/passportNo aren't collected by this
        // conversion form at all) falls back to whatever the matched
        // patient already had, not to empty.
        const parsedPhone = target.applyUpdates.phone ? parsePhone(target.applyUpdates.phone) : null;
        const nextEmail = target.applyUpdates.email || undefined;
        const merged: CompletenessInput = {
          firstName: target.applyUpdates.firstName ?? existingPatient.firstName,
          lastName: target.applyUpdates.lastName ?? existingPatient.lastName,
          email: nextEmail ?? existingPatient.email,
          phoneE164: target.applyUpdates.phone ? (parsedPhone?.e164 ?? null) : existingPatient.phoneE164,
          phoneInvalid: target.applyUpdates.phone ? (parsedPhone ? !parsedPhone.valid : true) : existingPatient.phoneInvalid,
          birthDate: existingPatient.birthDate,
          countryCode: existingPatient.countryCode,
          passportNo: existingPatient.passportNo,
        };
        const hasMedicalAnswers = (await tx.medicalAnswer.count({ where: { patientId: target.patientId } })) > 0;

        patient = await tx.patient.update({
          where: { id: target.patientId },
          data: { ...patientUpdateData(target.applyUpdates), completeness: calculateCompleteness(merged, hasMedicalAnswers) },
        });
      } else {
        patient = existingPatient;
      }
    }

    await tx.lead.update({
      where: { id: leadId },
      data: {
        patientId: patient.id,
        stageId: wonStage.id,
        lastActivityAt: new Date(),
        touchCount: { increment: 1 },
        firstContactAt: leavingNew && !lead.firstContactAt ? new Date() : undefined,
      },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId,
        userId: actorId,
        type: target.mode === "CREATE" ? "CONVERTED" : "LINKED_EXISTING_PATIENT",
        body: target.mode === "CREATE" ? "Converted to a new patient record" : "Linked to an existing patient record",
        meta: { patientId: patient.id },
      },
    });

    return { patientId: patient.id };
  });

  // convertLead always lands the lead on a WON-kind stage (`wonStage`
  // above) — unlike updateLeadStage, there's no "already was WON" case to
  // guard against, since a lead can only convert once (`lead.patientId`
  // already being set fails the transaction before reaching here).
  notifyCapiOfWonLead(clinicId, leadId);

  return result;
}
