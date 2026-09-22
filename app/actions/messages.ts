"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdminUser, requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { getClinicCurrentMonthBoundaries } from "@/lib/datetime";
import {
  getAgentMessageMetrics as getAgentMessageMetricsService,
  getConversationTranscript as getConversationTranscriptService,
  listConversations as listConversationsService,
  type AgentMessageMetrics,
  type ConversationListRow,
  type ConversationTranscript,
} from "@/lib/services/messages";
import { sendWhatsAppMessage } from "@/lib/services/wazzup-client";

/* -------------------------------------------------------------------------
 * Task 3.4c — WhatsApp Audit Archive Server Actions. Every action that
 * touches message *content* (`getConversationTranscript`) or the global,
 * cross-agent conversation list is `requireAdminUser`-gated — message
 * transcripts are health/personal data at least as sensitive as a
 * patient's own clinical record, and the plan's own spec names this
 * section "strictly ADMIN-only," same as Reports and Team. Only
 * `listPatientConversations` (Step 3, CRM integration) uses
 * `requireSessionUser`: it exposes conversation *metadata* only
 * (`contactPhone`/agent/`lastMessageAt`/`messageCount`, never a message's
 * own `body`) to whichever clinic member can already see that Patient
 * record at all — the same boundary `getPatientById` itself already
 * enforces (any signed-in clinic member, not ADMIN-only).
 * ---------------------------------------------------------------------- */

export interface ConversationListRowDto {
  id: string;
  contactPhone: string;
  agent: { id: string; name: string | null; email: string | null } | null;
  lastMessageAt: string | null;
  messageCount: number;
  leadId: string | null;
  patientId: string | null;
}

function toConversationListRowDto(row: ConversationListRow): ConversationListRowDto {
  return {
    id: row.id,
    contactPhone: row.contactPhone,
    agent: row.agent,
    lastMessageAt: row.lastMessageAt ? row.lastMessageAt.toISOString() : null,
    messageCount: row.messageCount,
    leadId: row.leadId,
    patientId: row.patientId,
  };
}

// A URL search param that's present but empty should behave like the key
// being absent — same convention every other search-params schema in this
// app follows (lib/validation/crm.ts's own `emptyStringToUndefined`).
const emptyStringToUndefined = (value: unknown) => (value === "" ? undefined : value);
const listConversationsSearchParamsSchema = z.object({
  page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()).default(1),
  perPage: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().max(100).optional()).default(20),
  search: z.preprocess(emptyStringToUndefined, z.string().trim().optional()),
  agentId: z.preprocess(emptyStringToUndefined, z.string().trim().optional()),
});

export interface ListConversationsResultDto {
  rows: ConversationListRowDto[];
  total: number;
}

/** Task 3.4c, Step 2.1 — the admin section's global conversation search
 * (`/admin/messages`). */
export async function listConversations(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ListConversationsResultDto> {
  const sessionUser = await requireAdminUser();
  const flatParams = Object.fromEntries(Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
  const { page, perPage, search, agentId } = listConversationsSearchParamsSchema.parse(flatParams);

  const { rows, total } = await listConversationsService(sessionUser.clinicId, { search, agentId }, page, perPage);
  return { rows: rows.map(toConversationListRowDto), total };
}

/** Task 3.4c, Step 3 — the Patient detail page's "Messages" tab. Every
 * conversation linked to this patient (almost always 0 or 1, but not
 * enforced by the schema — see prisma/schema.prisma's own note on why
 * `Conversation.patientId` isn't a shared-primary-key 1:1), newest first,
 * uncapped at the page level (`perPage: 50` is generous headroom, not a
 * real pagination UI — a patient with dozens of separate WhatsApp threads
 * would need one, but that's not a realistic case today). */
export async function listPatientConversations(patientId: string): Promise<ConversationListRowDto[]> {
  const sessionUser = await requireSessionUser();
  const { rows } = await listConversationsService(sessionUser.clinicId, { patientId }, 1, 50);
  return rows.map(toConversationListRowDto);
}

export interface MessageDto {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  body: string | null;
  mediaKey: string | null;
  mediaMime: string | null;
  sentAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  authorAgent: { id: string; name: string | null; email: string | null } | null;
}

export interface ConversationTranscriptDto {
  id: string;
  contactPhone: string;
  agent: { id: string; name: string | null; email: string | null } | null;
  lead: { id: string; fullName: string | null } | null;
  patient: { id: string; firstName: string; lastName: string } | null;
  lastMessageAt: string | null;
  messageCount: number;
  messages: MessageDto[];
}

function toConversationTranscriptDto(conversation: ConversationTranscript): ConversationTranscriptDto {
  return {
    id: conversation.id,
    contactPhone: conversation.contactPhone,
    agent: conversation.agent,
    lead: conversation.lead,
    patient: conversation.patient,
    lastMessageAt: conversation.lastMessageAt ? conversation.lastMessageAt.toISOString() : null,
    messageCount: conversation.messageCount,
    messages: conversation.messages.map((message) => ({
      id: message.id,
      direction: message.direction,
      body: message.body,
      mediaKey: message.mediaKey,
      mediaMime: message.mediaMime,
      sentAt: message.sentAt.toISOString(),
      deliveredAt: message.deliveredAt ? message.deliveredAt.toISOString() : null,
      readAt: message.readAt ? message.readAt.toISOString() : null,
      authorAgent: message.authorAgent,
    })),
  };
}

/**
 * Task 3.4c, Step 1.2/2.2 — the transcript read. `requireAdminUser()` here
 * is what actually gates message *content* (list views only ever show
 * metadata) — this is the one call site `getConversationTranscript`'s own
 * mandatory `TRANSCRIPT_VIEWED` audit write fires from, whether reached
 * from `/admin/messages/conversations/[id]` or the Patient detail page's
 * "Messages" tab. Returns `null` (not an error) for a not-found/wrong-
 * clinic id, same convention `getPatientById`'s own action wrapper uses —
 * the caller decides whether that means `notFound()` or an inline message.
 */
export async function getConversationTranscript(conversationId: string): Promise<ConversationTranscriptDto | null> {
  const sessionUser = await requireAdminUser();
  const conversation = await getConversationTranscriptService(sessionUser.clinicId, conversationId, sessionUser.id);
  return conversation ? toConversationTranscriptDto(conversation) : null;
}

export interface AgentMessageMetricsDto extends AgentMessageMetrics {
  /** The actual [from, to] window the metrics were computed over — same
   * "show which dates the default resolved to" contract
   * `ClinicMetricsDto.dateFrom`/`dateTo` (app/actions/reports.ts) already
   * establishes for the Sales Reporting dashboard. */
  dateFrom: string;
  dateTo: string;
}

const agentMetricsSearchParamsSchema = z.object({
  dateFrom: z.preprocess(emptyStringToUndefined, z.coerce.date().optional()),
  dateTo: z.preprocess(emptyStringToUndefined, z.coerce.date().optional()),
});

/** Task 3.4c, Step 2.3 — one agent's metrics for `/admin/messages/agents/
 * [agentId]`. Defaults to the current calendar month (clinic-local),
 * mirroring `getClinicMetrics`'s own default exactly (app/actions/
 * reports.ts) — same reasoning: an admin opening this page with no
 * explicit range wants "how's this agent doing this month," not an
 * unbounded all-time query. */
export async function getAgentMessageMetrics(
  agentId: string,
  rawSearchParams: Record<string, string | string[] | undefined>,
): Promise<AgentMessageMetricsDto> {
  const sessionUser = await requireAdminUser();
  const flatParams = Object.fromEntries(Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
  const parsed = agentMetricsSearchParamsSchema.parse(flatParams);

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: sessionUser.clinicId }, select: { timezone: true } });
  const defaultRange = getClinicCurrentMonthBoundaries(clinic.timezone);
  const from = parsed.dateFrom ?? defaultRange.start;
  // Inclusive end-of-day, same +1-day-then-treat-as-exclusive-bound
  // adjustment `getClinicMetrics` applies to an explicit `dateTo` — here
  // applied directly since the service's own `lte` takes the bound as-is.
  const to = parsed.dateTo ? new Date(parsed.dateTo.getTime() + 24 * 60 * 60 * 1000 - 1) : defaultRange.end;

  const metrics = await getAgentMessageMetricsService(sessionUser.clinicId, agentId, { from, to });
  return { ...metrics, dateFrom: from.toISOString(), dateTo: to.toISOString() };
}

const sendOutboundMessageSchema = z.object({
  conversationId: z.string().min(1),
  text: z.string().trim().min(1).max(4096),
});

/**
 * Phase 4.1 — lets a signed-in clinic member reply to a lead/patient's
 * WhatsApp thread without leaving this app. `requireSessionUser` only (not
 * `requireAdminUser`): replying is a day-to-day agent action, not an
 * audited read of message content — same clinic-membership boundary
 * `listPatientConversations` already uses for conversation metadata.
 * `sendWhatsAppMessage` (lib/services/wazzup-client.ts) itself re-checks
 * the conversation belongs to this caller's own clinic before sending
 * anything. Returns only the new message's id — every UI that renders the
 * result re-fetches the transcript afterward (`router.refresh()` for the
 * Server-Component admin page, an explicit re-fetch for the Patient tab's
 * client-held state), so there's nothing else a caller needs back here.
 */
export const sendOutboundMessage = createSafeAction(sendOutboundMessageSchema, requireSessionUser, async ({ conversationId, text }, user) => {
  const message = await sendWhatsAppMessage(user.clinicId, user.id, conversationId, text);
  revalidatePath(`/admin/messages/conversations/${conversationId}`);
  return { id: message.id };
});
