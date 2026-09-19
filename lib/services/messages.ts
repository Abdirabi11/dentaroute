import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 3.4c — the WhatsApp Audit Archive's read side: the admin-facing
 * conversation list, transcript reads (with their own mandatory audit
 * trail — see `getConversationTranscript`'s own note), and per-agent
 * responsiveness metrics.
 * ---------------------------------------------------------------------- */

const CONVERSATION_LIST_INCLUDE = {
  agent: { select: { id: true, name: true, email: true } },
} as const;

export type ConversationListRow = Prisma.ConversationGetPayload<{ include: typeof CONVERSATION_LIST_INCLUDE }>;

export interface ConversationListFilters {
  /** Matches against `contactPhone` — same "contains" convention every
   * other free-text search in this app uses (e.g. `listLeads`'s own
   * `search` filter). */
  search?: string;
  agentId?: string;
  /** Scopes to one Patient's/Lead's own threads — the Patient detail
   * page's "Messages" tab uses this instead of the admin section's own
   * global search/agentId filters. Mutually exclusive with `search`/
   * `agentId` in practice (every call site uses one or the other), but
   * nothing here enforces that — a caller combining them just gets the
   * intersection. */
  patientId?: string;
  leadId?: string;
}

export interface ListConversationsResult {
  rows: ConversationListRow[];
  total: number;
}

/** Task 3.4c, Step 1.1 — the admin section's global conversation search,
 * and (via `filters.patientId`) the Patient detail page's own "Messages"
 * tab. Metadata only (`contactPhone`/agent/`lastMessageAt`/`messageCount`)
 * — never message content, so unlike `getConversationTranscript` this
 * needs no audit trail: listing that a conversation exists isn't reading
 * what was said in it. */
export async function listConversations(
  clinicId: string,
  filters: ConversationListFilters,
  page: number,
  perPage: number,
): Promise<ListConversationsResult> {
  const where: Prisma.ConversationWhereInput = { clinicId };
  if (filters.search) where.contactPhone = { contains: filters.search };
  if (filters.agentId) where.agentId = filters.agentId;
  if (filters.patientId) where.patientId = filters.patientId;
  if (filters.leadId) where.leadId = filters.leadId;

  const [rows, total] = await Promise.all([
    prisma.conversation.findMany({
      where,
      include: CONVERSATION_LIST_INCLUDE,
      orderBy: { lastMessageAt: "desc" },
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.conversation.count({ where }),
  ]);

  return { rows, total };
}

const TRANSCRIPT_INCLUDE = {
  agent: { select: { id: true, name: true, email: true } },
  lead: { select: { id: true, fullName: true } },
  patient: { select: { id: true, firstName: true, lastName: true } },
  messages: {
    orderBy: { sentAt: "asc" },
    include: { authorAgent: { select: { id: true, name: true, email: true } } },
  },
} satisfies Prisma.ConversationInclude;

export type ConversationTranscript = Prisma.ConversationGetPayload<{ include: typeof TRANSCRIPT_INCLUDE }>;

/**
 * Task 3.4c, Step 1.2 — fetches one full transcript (every `Message`,
 * `sentAt` ascending — oldest first, chat-reading order). **CRITICAL,
 * non-negotiable per the plan's own spec:** every successful read writes a
 * `TRANSCRIPT_VIEWED` `AuditLog` entry naming `adminId` — "auditing the
 * auditors." Same shape `getPatientById`'s own `VIEWED` entry already
 * establishes (lib/services/patients.ts): written inline here, not via
 * `lib/audit.ts`'s `logAuditEvent` helper, since that helper's own
 * `AuditAction`/`AuditEntityType` unions don't (and needn't) cover every
 * literal string this schema's plain-`String` columns actually see across
 * the app — same reasoning `getPatientById` already settled on.
 *
 * Returns `null` for a wrong-clinic or missing id — same not-found
 * convention `getPatientById` uses — and deliberately writes no audit
 * entry in that case: nothing was actually viewed.
 */
export async function getConversationTranscript(clinicId: string, conversationId: string, adminId: string): Promise<ConversationTranscript | null> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: TRANSCRIPT_INCLUDE,
  });
  if (!conversation || conversation.clinicId !== clinicId) return null;

  await prisma.auditLog.create({
    data: { userId: adminId, clinicId, action: "TRANSCRIPT_VIEWED", entityType: "Conversation", entityId: conversationId },
  });

  return conversation;
}

export interface AgentMessageMetrics {
  /** Count of OUTBOUND messages this agent personally authored
   * (`Message.authorAgentId`) in the date range — not every outbound
   * message on a conversation assigned to them (a colleague can send a
   * message on someone else's thread), since "this agent's own volume" is
   * what a per-agent metric should mean. */
  totalOutboundVolume: number;
  /** Count of this agent's assigned conversations (`Conversation.agentId`)
   * whose most recent message is INBOUND and more than 24h old — a
   * customer who messaged and is still waiting, right now, for a reply.
   * Evaluated against "now," not the date range's own end — this is a
   * live operational signal ("who needs to reply today"), not a
   * historical count of how many conversations *ever* went quiet inside
   * the window. */
  conversationsNoReply24h: number;
  /** Median time from a conversation's first INBOUND message to the first
   * OUTBOUND message that followed it, across this agent's assigned
   * conversations whose last activity falls in the date range. `null`
   * when no conversation in range has both an inbound message and a reply
   * to compute a diff from. Computed in memory over the raw timestamp
   * diffs, per this task's own instruction, to keep the Prisma query
   * itself simple (Postgres has no portable "median" aggregate without a
   * raw query). */
  medianFirstResponseMs: number | null;
}

function median(sortedAscending: number[]): number {
  const mid = Math.floor(sortedAscending.length / 2);
  return sortedAscending.length % 2 !== 0 ? sortedAscending[mid] : (sortedAscending[mid - 1] + sortedAscending[mid]) / 2;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Task 3.4c, Step 1.3 — an agent's WhatsApp responsiveness for a date
 * range. `dateRange` scopes which conversations are considered via
 * `lastMessageAt` (this agent's own recently-active threads within the
 * window) — each matched conversation's *entire* message history is then
 * fetched to compute the no-reply/first-response signals correctly (a
 * first inbound message from before the window's start, replied to inside
 * it, is still a real first-response time). */
export async function getAgentMessageMetrics(clinicId: string, agentId: string, dateRange: { from: Date; to: Date }): Promise<AgentMessageMetrics> {
  const [totalOutboundVolume, conversations] = await Promise.all([
    prisma.message.count({
      where: { clinicId, authorAgentId: agentId, direction: "OUTBOUND", sentAt: { gte: dateRange.from, lte: dateRange.to } },
    }),
    prisma.conversation.findMany({
      where: { clinicId, agentId, lastMessageAt: { gte: dateRange.from, lte: dateRange.to } },
      select: { messages: { orderBy: { sentAt: "asc" }, select: { direction: true, sentAt: true } } },
    }),
  ]);

  const now = new Date();
  let conversationsNoReply24h = 0;
  const firstResponseDiffsMs: number[] = [];

  for (const { messages } of conversations) {
    if (messages.length === 0) continue;

    const last = messages[messages.length - 1];
    if (last.direction === "INBOUND" && now.getTime() - last.sentAt.getTime() > DAY_MS) {
      conversationsNoReply24h++;
    }

    const firstInbound = messages.find((m) => m.direction === "INBOUND");
    if (firstInbound) {
      const firstReply = messages.find((m) => m.direction === "OUTBOUND" && m.sentAt.getTime() >= firstInbound.sentAt.getTime());
      if (firstReply) {
        firstResponseDiffsMs.push(firstReply.sentAt.getTime() - firstInbound.sentAt.getTime());
      }
    }
  }

  firstResponseDiffsMs.sort((a, b) => a - b);

  return {
    totalOutboundVolume,
    conversationsNoReply24h,
    medianFirstResponseMs: firstResponseDiffsMs.length > 0 ? median(firstResponseDiffsMs) : null,
  };
}
