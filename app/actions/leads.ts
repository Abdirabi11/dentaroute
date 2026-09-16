"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { createLeadSchema, listLeadsSearchParamsSchema } from "@/lib/validation/crm";
import {
  checkPhoneDuplicate as checkPhoneDuplicateService,
  createLead as createLeadService,
  getAssignableAgents as getAssignableAgentsService,
  getClinicTimezone as getClinicTimezoneService,
  getLeadById as getLeadByIdService,
  listLeads as listLeadsService,
  type LeadListRow,
  type PhoneDuplicateSummary,
} from "@/lib/services/leads";

/** ISO-string, plain-object row shape for the client — this codebase never
 * returns a raw `Date` from a Server Action (see app/actions/treatments.ts's
 * SAAS-07 note, and app/actions/apikeys.ts's `ApiKeyRow`). */
export interface LeadListRowDto {
  id: string;
  fullName: string | null;
  phoneRaw: string;
  phoneInvalid: boolean;
  email: string | null;
  country: string | null;
  createdAt: string;
  lastActivityAt: string | null;
  stage: { name: string; color: string };
  source: { name: string };
  assignedTo: { name: string | null; email: string | null } | null;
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
    phoneInvalid: lead.phoneInvalid,
    email: lead.email,
    country: lead.country,
    createdAt: lead.createdAt.toISOString(),
    lastActivityAt: lead.lastActivityAt ? lead.lastActivityAt.toISOString() : null,
    stage: { name: lead.stage.name, color: lead.stage.color },
    source: { name: lead.source.name },
    assignedTo: lead.assignedTo ? { name: lead.assignedTo.name, email: lead.assignedTo.email } : null,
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
    filters: {
      search: parsed.search,
      dateRange: { from: parsed.dateFrom, to: parsed.dateTo },
      opDateRange: { from: parsed.opDateFrom, to: parsed.opDateTo },
      agentId: parsed.agentId,
      teamId: parsed.teamId,
      stageId: parsed.stageId,
      sourceId: parsed.sourceId,
      serviceId: parsed.serviceId,
      needsCleanup: parsed.needsCleanup,
    },
    scope: { userId: sessionUser.id, viewAll },
  });

  return { rows: result.rows.map(toListRowDto), total: result.total };
}

export async function getClinicTimezone(): Promise<string> {
  const sessionUser = await requireSessionUser();
  return getClinicTimezoneService(sessionUser.clinicId);
}

/** Ownership-gated the same way app/actions/treatments.ts's
 * `getTreatmentPlanById` is: `null` for a lead outside the caller's
 * clinic, same shape a genuinely missing id produces, so an unauthorized
 * request reads as "doesn't exist" rather than confirming one does. */
export async function getLeadById(id: string) {
  const sessionUser = await requireSessionUser();
  return getLeadByIdService(sessionUser.clinicId, id);
}
