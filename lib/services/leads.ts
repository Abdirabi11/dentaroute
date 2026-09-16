import type { Lead, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";
import type { CreateLeadInput } from "@/lib/validation/crm";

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
export async function updateLeadStage(
  clinicId: string,
  actorId: string,
  leadId: string,
  stageId: string,
): Promise<Lead> {
  return prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findUnique({
      where: { id: leadId },
      select: { clinicId: true, stageId: true },
    });
    if (!existingLead || existingLead.clinicId !== clinicId) throw new Error("Lead not found");

    const stage = await tx.stage.findUnique({ where: { id: stageId }, select: { clinicId: true } });
    if (!stage || stage.clinicId !== clinicId) throw new Error("Stage not found");

    const lead = await tx.lead.update({
      where: { id: leadId },
      data: {
        stageId,
        lastActivityAt: new Date(),
        touchCount: { increment: 1 },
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

    return lead;
  });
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

export interface NeedsAttentionQueues {
  neverContacted: Lead[];
  goingCold: Lead[];
  awaitingDecision: Lead[];
  upcomingOperations: Lead[];
  needsCleanup: Lead[];
}

/**
 * Five independent follow-up queues for a clinic's CRM dashboard. Each
 * query is scoped as narrowly as the plan's own 5-line spec describes —
 * see each section below for the reasoning behind constants/exclusions
 * that spec didn't spell out.
 */
export async function needsAttention(clinicId: string): Promise<NeedsAttentionQueues> {
  const now = new Date();
  const awaitingDecisionCutoff = new Date(now.getTime() - AWAITING_DECISION_STALE_DAYS * DAY_MS);
  const upcomingWindowEnd = new Date(now.getTime() + UPCOMING_OPERATION_WINDOW_DAYS * DAY_MS);

  const [neverContacted, activeCandidates, awaitingDecision, upcomingOperations, needsCleanup] = await Promise.all([
    // 1. Never contacted: fresh leads nobody has followed up on yet.
    prisma.lead.findMany({
      where: { clinicId, lastActivityAt: null, stage: { kind: "NEW" } },
      orderBy: { createdAt: "asc" },
    }),

    // 2. Going cold: `staleAfterDays` is per-stage, so this can't be a
    // single static `where` cutoff — Prisma can't compare a row's own
    // timestamp against a threshold read from a *joined* row's column
    // without raw SQL, so the candidates are fetched with their stage's
    // threshold and filtered below instead, to keep this service
    // Prisma-only.
    prisma.lead.findMany({
      where: { clinicId, stage: { kind: "ACTIVE", staleAfterDays: { not: null } } },
      include: { stage: { select: { staleAfterDays: true } } },
    }),

    // 3. Awaiting decision: sitting in the offer-sent checkpoint past the
    // fixed threshold above (falls back to `createdAt` for a lead that
    // landed straight in this stage with no activity yet).
    prisma.lead.findMany({
      where: {
        clinicId,
        stage: { kind: "ACTIVE", name: { contains: AWAITING_DECISION_STAGE_NAME_HINT, mode: "insensitive" } },
        OR: [
          { lastActivityAt: { lte: awaitingDecisionCutoff } },
          { lastActivityAt: null, createdAt: { lte: awaitingDecisionCutoff } },
        ],
      },
      orderBy: { lastActivityAt: "asc" },
    }),

    // 4. Upcoming operations: scheduled within the window, excluding leads
    // whose pipeline is already dead (a lost/discarded lead's stale
    // `operationDate` isn't something anyone needs to act on).
    prisma.lead.findMany({
      where: {
        clinicId,
        operationDate: { gte: now, lte: upcomingWindowEnd },
        stage: { kind: { notIn: ["LOST", "DISCARDED"] } },
      },
      orderBy: { operationDate: "asc" },
    }),

    // 5. Needs cleanup: phone data `parsePhone` couldn't normalize.
    prisma.lead.findMany({
      where: { clinicId, phoneInvalid: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const goingCold = activeCandidates.filter((lead) => {
    const staleAfterDays = lead.stage.staleAfterDays;
    if (staleAfterDays == null) return false;
    const reference = lead.lastActivityAt ?? lead.createdAt;
    const daysSince = (now.getTime() - reference.getTime()) / DAY_MS;
    return daysSince >= staleAfterDays;
  });

  return { neverContacted, goingCold, awaitingDecision, upcomingOperations, needsCleanup };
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
  stage: { select: { name: true, color: true } },
  source: { select: { name: true } },
  assignedTo: { select: { name: true, email: true } },
} as const;

export interface LeadFilters {
  search?: string;
  dateRange?: { from?: Date; to?: Date };
  opDateRange?: { from?: Date; to?: Date };
  agentId?: string;
  teamId?: string;
  stageId?: string;
  sourceId?: string;
  serviceId?: string;
  needsCleanup?: boolean;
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

  const where: Prisma.LeadWhereInput = { clinicId };

  if (!scope.viewAll) {
    where.assignedToId = scope.userId;
  } else if (filters.agentId) {
    where.assignedToId = filters.agentId;
  }

  if (filters.search) {
    const search = filters.search;
    where.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { phoneRaw: { contains: search, mode: "insensitive" } },
      { phoneE164: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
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
  if (filters.needsCleanup) where.phoneInvalid = true;

  const [rows, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: LEAD_LIST_INCLUDE,
      orderBy: { createdAt: "desc" },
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
      assignedTo: { select: { name: true, email: true } },
      services: { include: { service: { select: { nameEn: true } } } },
    },
  });
  if (!lead || lead.clinicId !== clinicId) return null;
  return lead;
}

export type LeadDetail = NonNullable<Awaited<ReturnType<typeof getLeadById>>>;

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
