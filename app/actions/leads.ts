"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import type { Currency } from "@/lib/types";
import {
  addLeadNoteSchema,
  assignLeadSchema,
  convertLeadSchema,
  createLeadSchema,
  listLeadsSearchParamsSchema,
  toggleLeadServiceSchema,
  toggleLeadTagSchema,
  updateLeadInfoSchema,
  updateLeadSourceSchema,
  updateLeadStageSchema,
  updateLeadTeamSchema,
} from "@/lib/validation/crm";
import {
  addLeadNote as addLeadNoteService,
  addLeadService as addLeadServiceService,
  addLeadTag as addLeadTagService,
  assignLead as assignLeadService,
  checkPhoneDuplicate as checkPhoneDuplicateService,
  convertLead as convertLeadService,
  createLead as createLeadService,
  findPatientMatches as findPatientMatchesService,
  getAssignableAgents as getAssignableAgentsService,
  getClinicTimezone as getClinicTimezoneService,
  getLeadById as getLeadByIdService,
  listLeads as listLeadsService,
  needsAttention as needsAttentionService,
  removeLeadService as removeLeadServiceService,
  removeLeadTag as removeLeadTagService,
  updateLeadInfo as updateLeadInfoService,
  updateLeadStage as updateLeadStageService,
  updateLeadTeam as updateLeadTeamService,
  updateLeadSource as updateLeadSourceService,
  type LeadAttentionPreviewRow,
  type LeadDetail,
  type LeadListRow,
  type NeedsAttentionBucket,
  type PatientMatchCandidate,
  type PhoneDuplicateSummary,
  type TaskAttentionBucket,
  type TaskAttentionPreviewRow,
} from "@/lib/services/leads";

/** ISO-string, plain-object row shape for the client — this codebase never
 * returns a raw `Date` from a Server Action (see app/actions/treatments.ts's
 * SAAS-07 note, and app/actions/apikeys.ts's `ApiKeyRow`). */
export interface LeadListRowDto {
  id: string;
  fullName: string | null;
  phoneRaw: string;
  phoneE164: string | null;
  phoneInvalid: boolean;
  email: string | null;
  country: string | null;
  treatmentInterest: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string | null;
  stage: { id: string; name: string; color: string };
  source: { id: string; name: string };
  assignedTo: { id: string; name: string | null; email: string | null } | null;
  services: { id: string; nameEn: string; nameTr: string | null }[];
}

export interface ListLeadsResultDto {
  rows: LeadListRowDto[];
  total: number;
}

function toListRowDto(lead: LeadListRow): LeadListRowDto {
  return {
    id: lead.id,
    fullName: lead.fullName,
    phoneRaw: lead.phoneRaw,
    phoneE164: lead.phoneE164,
    phoneInvalid: lead.phoneInvalid,
    email: lead.email,
    country: lead.country,
    treatmentInterest: lead.treatmentInterest,
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
    lastActivityAt: lead.lastActivityAt ? lead.lastActivityAt.toISOString() : null,
    stage: { id: lead.stage.id, name: lead.stage.name, color: lead.stage.color },
    source: { id: lead.source.id, name: lead.source.name },
    assignedTo: lead.assignedTo ? { id: lead.assignedTo.id, name: lead.assignedTo.name, email: lead.assignedTo.email } : null,
    services: lead.services.map(({ service }) => service),
  };
}

export const createLead = createSafeAction(createLeadSchema, requireSessionUser, async (input, user) => {
  const lead = await createLeadService(user.clinicId, user.id, input);
  revalidatePath("/leads");
  return { id: lead.id };
});

/**
 * Not `createSafeAction`-wrapped — same reasoning as
 * app/actions/merge.ts's `getMergeCandidates`: this is a read triggered by
 * a UI interaction (the phone field's `onBlur`), not a form submission, so
 * there's no field-level error to report back. Never blocks anything by
 * itself — the caller (LeadCreateForm.tsx) only ever uses the result to
 * render an advisory warning.
 */
export async function checkPhoneDuplicate(phoneE164: string): Promise<PhoneDuplicateSummary> {
  const sessionUser = await requireSessionUser();
  return checkPhoneDuplicateService(sessionUser.clinicId, phoneE164);
}

export async function getAssignableAgents() {
  const sessionUser = await requireSessionUser();
  return getAssignableAgentsService(sessionUser.clinicId);
}

/**
 * Safely extracts pagination/filters from the page's raw `searchParams`
 * (every value a URL query string can ever produce is `string |
 * string[] | undefined`) and computes `scope` from the session — never
 * from the client. `viewAll` is true for an ADMIN regardless of the
 * `viewAllLeads` flag (an admin sees everything, matching every other
 * admin-privilege check in this app), or for anyone that flag is actually
 * set on.
 */
export async function listLeads(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ListLeadsResultDto> {
  const sessionUser = await requireSessionUser();

  const flatParams = Object.fromEntries(
    Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const parsed = listLeadsSearchParamsSchema.parse(flatParams);
  const viewAll = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;

  const result = await listLeadsService(sessionUser.clinicId, {
    page: parsed.page,
    perPage: parsed.perPage,
    sort: parsed.sort,
    filters: {
      search: parsed.search,
      dateRange: { from: parsed.dateFrom, to: parsed.dateTo },
      opDateRange: { from: parsed.opDateFrom, to: parsed.opDateTo },
      agentId: parsed.agentId,
      teamId: parsed.teamId,
      stageId: parsed.stageId,
      sourceId: parsed.sourceId,
      serviceId: parsed.serviceId,
      tagId: parsed.tagId,
      needsCleanup: parsed.needsCleanup,
      neverContacted: parsed.neverContacted,
      goingCold: parsed.goingCold,
      awaitingDecision: parsed.awaitingDecision,
      priorityLeads: parsed.priorityLeads,
    },
    scope: { userId: sessionUser.id, viewAll },
  });

  return { rows: result.rows.map(toListRowDto), total: result.total };
}

export async function getClinicTimezone(): Promise<string> {
  const sessionUser = await requireSessionUser();
  return getClinicTimezoneService(sessionUser.clinicId);
}

/** ISO-string DTO for the full lead detail view — same "never a raw Date
 * across a Server Action" discipline as `LeadListRowDto` above, just
 * deeper: activities and the patient's treatment plans each carry their
 * own timestamps too. */
export interface LeadDetailDto {
  id: string;
  fullName: string | null;
  phoneRaw: string;
  phoneE164: string | null;
  phoneCountry: string | null;
  phoneInvalid: boolean;
  email: string | null;
  country: string | null;
  gender: string | null;
  contactLang: string | null;
  operationDate: string | null;
  lastActivityAt: string | null;
  touchCount: number;
  createdAt: string;
  stage: { id: string; name: string; color: string; kind: string };
  source: { id: string; name: string };
  team: { id: string; name: string } | null;
  assignedTo: { id: string; name: string | null; email: string | null } | null;
  services: Array<{
    serviceId: string;
    nameEn: string;
    catalogItem: { name: string; priceMinor: number; currency: string } | null;
  }>;
  // Phase 2: Lead Tags.
  tags: Array<{ tagId: string; label: string; color: string }>;
  activities: Array<{
    id: string;
    type: string;
    body: string | null;
    meta: unknown;
    userId: string;
    createdAt: string;
  }>;
  patient: {
    id: string;
    fullName: string;
    treatmentPlans: Array<{
      id: string;
      title: string;
      status: string;
      currency: Currency;
      totalMinor: number;
      createdAt: string;
      validUntil: string | null;
    }>;
  } | null;
}

function toLeadDetailDto(lead: LeadDetail): LeadDetailDto {
  return {
    id: lead.id,
    fullName: lead.fullName,
    phoneRaw: lead.phoneRaw,
    phoneE164: lead.phoneE164,
    phoneCountry: lead.phoneCountry,
    phoneInvalid: lead.phoneInvalid,
    email: lead.email,
    country: lead.country,
    gender: lead.gender,
    contactLang: lead.contactLang,
    operationDate: lead.operationDate ? lead.operationDate.toISOString() : null,
    lastActivityAt: lead.lastActivityAt ? lead.lastActivityAt.toISOString() : null,
    touchCount: lead.touchCount,
    createdAt: lead.createdAt.toISOString(),
    stage: { id: lead.stage.id, name: lead.stage.name, color: lead.stage.color, kind: lead.stage.kind },
    source: { id: lead.source.id, name: lead.source.name },
    team: lead.team ? { id: lead.team.id, name: lead.team.name } : null,
    assignedTo: lead.assignedTo ? { id: lead.assignedTo.id, name: lead.assignedTo.name, email: lead.assignedTo.email } : null,
    services: lead.services.map((link) => ({
      serviceId: link.serviceId,
      nameEn: link.service.nameEn,
      catalogItem: link.service.catalogItem
        ? {
            name: link.service.catalogItem.name,
            priceMinor: link.service.catalogItem.priceMinor,
            currency: link.service.catalogItem.currency,
          }
        : null,
    })),
    tags: lead.tags.map((link) => ({ tagId: link.tagId, label: link.tag.label, color: link.tag.color })),
    activities: lead.activities.map((activity) => ({
      id: activity.id,
      type: activity.type,
      body: activity.body,
      meta: activity.meta,
      userId: activity.userId,
      createdAt: activity.createdAt.toISOString(),
    })),
    patient: lead.patient
      ? {
          id: lead.patient.id,
          fullName: `${lead.patient.firstName} ${lead.patient.lastName}`.trim(),
          treatmentPlans: lead.patient.treatmentPlans.map((plan) => ({
            id: plan.id,
            title: plan.title,
            status: plan.status,
            currency: plan.currency,
            totalMinor: plan.totalMinor,
            createdAt: plan.createdAt.toISOString(),
            validUntil: plan.validUntil ? plan.validUntil.toISOString() : null,
          })),
        }
      : null,
  };
}

/** Ownership-gated the same way app/actions/treatments.ts's
 * `getTreatmentPlanById` is: `null` for a lead outside the caller's
 * clinic, same shape a genuinely missing id produces, so an unauthorized
 * request reads as "doesn't exist" rather than confirming one does. */
export async function getLeadById(id: string): Promise<LeadDetailDto | null> {
  const sessionUser = await requireSessionUser();
  const lead = await getLeadByIdService(sessionUser.clinicId, id);
  return lead ? toLeadDetailDto(lead) : null;
}

export const updateLeadStage = createSafeAction(updateLeadStageSchema, requireSessionUser, async ({ id, stageId }, user) => {
  const lead = await updateLeadStageService(user.clinicId, user.id, id, stageId);
  revalidatePath(`/leads/${id}`);
  revalidatePath("/leads");
  return { id: lead.id };
});

export const updateLeadSource = createSafeAction(updateLeadSourceSchema, requireSessionUser, async ({ id, sourceId }, user) => {
  const lead = await updateLeadSourceService(user.clinicId, user.id, id, sourceId);
  revalidatePath(`/leads/${id}`);
  revalidatePath("/leads");
  return { id: lead.id };
});

export const assignLead = createSafeAction(assignLeadSchema, requireSessionUser, async ({ id, assignedToId }, user) => {
  const lead = await assignLeadService(user.clinicId, user.id, id, assignedToId);
  revalidatePath(`/leads/${id}`);
  revalidatePath("/leads");
  return { id: lead.id };
});

export const updateLeadTeam = createSafeAction(updateLeadTeamSchema, requireSessionUser, async ({ id, teamId }, user) => {
  const lead = await updateLeadTeamService(user.clinicId, user.id, id, teamId);
  revalidatePath(`/leads/${id}`);
  revalidatePath("/leads");
  return { id: lead.id };
});

export const addLeadNote = createSafeAction(addLeadNoteSchema, requireSessionUser, async ({ id, body }, user) => {
  const lead = await addLeadNoteService(user.clinicId, user.id, id, body);
  revalidatePath(`/leads/${id}`);
  return { id: lead.id };
});

export const updateLeadInfo = createSafeAction(updateLeadInfoSchema, requireSessionUser, async (input, user) => {
  const lead = await updateLeadInfoService(user.clinicId, input.id, input);
  revalidatePath(`/leads/${input.id}`);
  revalidatePath("/leads");
  return { id: lead.id };
});

export const addLeadServiceLink = createSafeAction(toggleLeadServiceSchema, requireSessionUser, async ({ id, serviceId }, user) => {
  const lead = await addLeadServiceService(user.clinicId, user.id, id, serviceId);
  revalidatePath(`/leads/${id}`);
  return { id: lead.id };
});

export const removeLeadServiceLink = createSafeAction(
  toggleLeadServiceSchema,
  requireSessionUser,
  async ({ id, serviceId }, user) => {
    const lead = await removeLeadServiceService(user.clinicId, user.id, id, serviceId);
    revalidatePath(`/leads/${id}`);
    return { id: lead.id };
  },
);

export const addLeadTag = createSafeAction(toggleLeadTagSchema, requireSessionUser, async ({ id, tagId }, user) => {
  const lead = await addLeadTagService(user.clinicId, user.id, id, tagId);
  revalidatePath(`/leads/${id}`);
  return { id: lead.id };
});

export const removeLeadTag = createSafeAction(toggleLeadTagSchema, requireSessionUser, async ({ id, tagId }, user) => {
  const lead = await removeLeadTagService(user.clinicId, user.id, id, tagId);
  revalidatePath(`/leads/${id}`);
  return { id: lead.id };
});

/** ISO-string DTO for one `needsAttention` bucket row — same discipline as
 * `LeadListRowDto`/`LeadDetailDto` above. */
export interface NeedsAttentionPreviewRowDto {
  id: string;
  fullName: string | null;
  phoneRaw: string;
  stageName: string;
  lastActivityAt: string | null;
  createdAt: string;
  operationDate: string | null;
}

export interface NeedsAttentionBucketDto {
  count: number;
  preview: NeedsAttentionPreviewRowDto[];
}

/** Phase 2 Task 16 — ISO-string DTO for one `tasksDueToday`/`tasksOverdue`
 * preview row. Distinct from `NeedsAttentionPreviewRowDto` since it
 * previews a Task, not a Lead — see `TaskAttentionPreviewRow`'s own note
 * in lib/services/leads.ts. */
export interface TaskAttentionPreviewRowDto {
  id: string;
  title: string;
  type: string;
  dueAt: string;
  leadId: string;
  leadFullName: string | null;
  leadPhoneRaw: string;
}

export interface TaskAttentionBucketDto {
  count: number;
  preview: TaskAttentionPreviewRowDto[];
}

export interface NeedsAttentionQueuesDto {
  neverContacted: NeedsAttentionBucketDto;
  goingCold: NeedsAttentionBucketDto;
  awaitingDecision: NeedsAttentionBucketDto;
  upcomingOperations: NeedsAttentionBucketDto;
  needsCleanup: NeedsAttentionBucketDto;
  priorityLeads: NeedsAttentionBucketDto;
  tasksDueToday: TaskAttentionBucketDto;
  tasksOverdue: TaskAttentionBucketDto;
}

function toAttentionPreviewDto(row: LeadAttentionPreviewRow): NeedsAttentionPreviewRowDto {
  return {
    id: row.id,
    fullName: row.fullName,
    phoneRaw: row.phoneRaw,
    stageName: row.stage.name,
    lastActivityAt: row.lastActivityAt ? row.lastActivityAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    operationDate: row.operationDate ? row.operationDate.toISOString() : null,
  };
}

function toAttentionBucketDto(bucket: NeedsAttentionBucket): NeedsAttentionBucketDto {
  return { count: bucket.count, preview: bucket.preview.map(toAttentionPreviewDto) };
}

function toTaskAttentionPreviewDto(row: TaskAttentionPreviewRow): TaskAttentionPreviewRowDto {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    dueAt: row.dueAt.toISOString(),
    leadId: row.leadId,
    leadFullName: row.leadFullName,
    leadPhoneRaw: row.leadPhoneRaw,
  };
}

function toTaskAttentionBucketDto(bucket: TaskAttentionBucket): TaskAttentionBucketDto {
  return { count: bucket.count, preview: bucket.preview.map(toTaskAttentionPreviewDto) };
}

/**
 * The 8 follow-up queues for the Needs Attention dashboard (6 Lead-based,
 * plus Phase 2 Task 16's 2 Task-based ones). `viewAll` computed the same
 * way `listLeads`/`listTasks` already compute it — an ADMIN, or anyone
 * with `viewAllLeads` set, sees every clinic member's leads/tasks;
 * everyone else sees only their own.
 */
export async function getNeedsAttention(): Promise<NeedsAttentionQueuesDto> {
  const sessionUser = await requireSessionUser();
  const viewAll = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;
  const clinicTimezone = await getClinicTimezoneService(sessionUser.clinicId);
  const queues = await needsAttentionService(sessionUser.clinicId, { userId: sessionUser.id, viewAll }, clinicTimezone);

  return {
    neverContacted: toAttentionBucketDto(queues.neverContacted),
    goingCold: toAttentionBucketDto(queues.goingCold),
    awaitingDecision: toAttentionBucketDto(queues.awaitingDecision),
    upcomingOperations: toAttentionBucketDto(queues.upcomingOperations),
    needsCleanup: toAttentionBucketDto(queues.needsCleanup),
    priorityLeads: toAttentionBucketDto(queues.priorityLeads),
    tasksDueToday: toTaskAttentionBucketDto(queues.tasksDueToday),
    tasksOverdue: toTaskAttentionBucketDto(queues.tasksOverdue),
  };
}

/* -------------------------------------------------------------------------
 * The Conversion Flow — Match, Link vs Create.
 * ---------------------------------------------------------------------- */

/** ISO-string DTO for one candidate `Patient` row — same discipline as
 * every other DTO in this file. */
export interface PatientMatchDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  phoneE164: string | null;
  caseId: string | null;
  age: number | null;
  gender: string | null;
  countryOfResidence: string | null;
  createdAt: string;
}

export interface PatientMatchesDto {
  exact: PatientMatchDto[];
  fuzzy: PatientMatchDto[];
}

function toPatientMatchDto(patient: PatientMatchCandidate): PatientMatchDto {
  return {
    id: patient.id,
    firstName: patient.firstName,
    lastName: patient.lastName,
    email: patient.email,
    phone: patient.phone,
    phoneE164: patient.phoneE164,
    caseId: patient.caseId,
    age: patient.age,
    gender: patient.gender,
    countryOfResidence: patient.countryOfResidence,
    createdAt: patient.createdAt.toISOString(),
  };
}

/**
 * Not `createSafeAction`-wrapped — same reasoning as `checkPhoneDuplicate`/
 * `getLeadById` above: this is a plain read (the Convert page's own initial
 * fetch), not a form submission with field-level errors to report.
 * Ownership-gated by `findPatientMatchesService` itself (throws "Lead not
 * found" for a lead outside the caller's clinic).
 */
export async function findPatientMatches(leadId: string): Promise<PatientMatchesDto> {
  const sessionUser = await requireSessionUser();
  const matches = await findPatientMatchesService(sessionUser.clinicId, leadId);
  return { exact: matches.exact.map(toPatientMatchDto), fuzzy: matches.fuzzy.map(toPatientMatchDto) };
}

export const convertLead = createSafeAction(convertLeadSchema, requireSessionUser, async (input, user) => {
  const { id, ...target } = input;
  const result = await convertLeadService(user.clinicId, user.id, id, target);
  revalidatePath(`/leads/${id}`);
  revalidatePath("/leads");
  return result;
});
