import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";

/* -------------------------------------------------------------------------
 * Task 3.4b — turns one Wazzup webhook delivery into `Conversation`/
 * `Message` rows. Unlike Meta's own adapter (verified against live Graph
 * API docs at implementation time — see lib/ingestion/meta-adapter.ts's own
 * note), this task gave no real Wazzup payload sample to build against, so
 * `WazzupWebhookMessage` below is this processor's own minimal, explicit
 * contract — confirm the actual field names against a real delivery (or
 * Wazzup's docs) before this goes live, and adjust `parseWazzupMessages`
 * accordingly. Everything downstream of that shape (matching, upsert,
 * idempotency) is real.
 * ---------------------------------------------------------------------- */

export interface WazzupWebhookMessage {
  messageId: string; // provider message id — this app's own idempotency key
  chatId: string; // provider chat/conversation id
  contactPhone: string; // raw, as Wazzup sends it — normalized below
  direction: "inbound" | "outbound";
  text?: string;
  mediaUrl?: string;
  mediaMimeType?: string;
  timestamp: string; // ISO 8601
  deliveredAt?: string;
  readAt?: string;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * Best-effort extraction, not strict parsing — one malformed message in a
 * batch delivery (a provider bug, an unexpected field) must never take the
 * rest of that delivery down with it. A candidate missing any required
 * field is silently skipped rather than throwing.
 */
export function parseWazzupMessages(payload: unknown): WazzupWebhookMessage[] {
  const candidates = (payload as { messages?: unknown[] } | null | undefined)?.messages;
  if (!Array.isArray(candidates)) return [];

  return candidates
    .filter((candidate): candidate is Record<string, unknown> => typeof candidate === "object" && candidate !== null)
    .filter(
      (candidate) =>
        isNonEmptyString(candidate.messageId) &&
        isNonEmptyString(candidate.chatId) &&
        isNonEmptyString(candidate.contactPhone) &&
        (candidate.direction === "inbound" || candidate.direction === "outbound") &&
        isNonEmptyString(candidate.timestamp),
    )
    .map((candidate) => candidate as unknown as WazzupWebhookMessage);
}

function parseSentAt(timestamp: string): Date {
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

/**
 * Task 3.4b, Step 3.3 — Patient first, Lead second, same priority order
 * `lib/services/leads.ts`'s own conversion flow gives a matched phone (a
 * Patient is the more "resolved" identity of the two). Only attempted when
 * the phone actually parsed to a real E.164 — an unparsable number can't
 * reliably match anything, but the conversation/message are still recorded
 * (see `processWazzupWebhook`'s own note on why nothing gets dropped).
 */
async function resolveMatch(clinicId: string, phoneE164: string | null): Promise<{ patientId: string | null; leadId: string | null }> {
  if (!phoneE164) return { patientId: null, leadId: null };

  const patient = await prisma.patient.findFirst({ where: { clinicId, phoneE164, deletedAt: null }, select: { id: true } });
  if (patient) return { patientId: patient.id, leadId: null };

  const lead = await prisma.lead.findFirst({ where: { clinicId, phoneE164 }, select: { id: true } });
  return { patientId: null, leadId: lead?.id ?? null };
}

/** Task 3.4b, Step 3.5 — "mock the attachment copy logic": a deterministic
 * placeholder key, not a real object-store upload. Whichever future task
 * wires up the real copy (mirroring `PatientMedia.storageKey`'s own R2
 * convention) replaces this, not `mediaUrl` itself — the provider's own
 * media URL is never persisted verbatim (it's typically short-lived and,
 * for WhatsApp media, requires the provider's own auth to fetch), so a
 * message with `mediaUrl` but no real copy yet still needs *something*
 * non-null recorded to know media was present at all. */
function mockMediaKey(clinicId: string, messageId: string): string {
  return `wazzup-media/${clinicId}/${messageId}`;
}

/**
 * Task 3.4b — one Wazzup webhook delivery can carry more than one message;
 * each is matched, upserted, and idempotency-checked independently, so a
 * partial failure partway through a batch never loses the messages that
 * already succeeded (unlike a single all-or-nothing transaction over the
 * whole delivery).
 */
export async function processWazzupWebhook(clinicId: string, payload: unknown): Promise<void> {
  const messages = parseWazzupMessages(payload);

  for (const msg of messages) {
    // `@@unique([clinicId, externalId])` on Message — same "a redelivered
    // webhook must be harmless" rule Task 3.3a's own IngestedLead already
    // established. Checked before touching the Conversation row at all, so
    // a redelivery never double-counts `messageCount`.
    const existing = await prisma.message.findUnique({
      where: { clinicId_externalId: { clinicId, externalId: msg.messageId } },
      select: { id: true },
    });
    if (existing) continue;

    const parsedPhone = parsePhone(msg.contactPhone);
    // Never drop a message just because the phone didn't parse — the
    // contact identity is best-effort, the message itself is not.
    const contactPhone = parsedPhone.e164 ?? msg.contactPhone;
    const match = await resolveMatch(clinicId, parsedPhone.e164);
    const sentAt = parseSentAt(msg.timestamp);

    try {
      await prisma.$transaction(async (tx) => {
        const conversation = await tx.conversation.upsert({
          where: { clinicId_channel_externalId: { clinicId, channel: "whatsapp", externalId: msg.chatId } },
          create: {
            clinicId,
            channel: "whatsapp",
            externalId: msg.chatId,
            contactPhone,
            leadId: match.leadId,
            patientId: match.patientId,
            lastMessageAt: sentAt,
            messageCount: 1,
          },
          update: {
            // A match found on a later message (e.g. this Lead didn't exist
            // yet when the thread started) is attached; a miss never
            // clobbers a link an earlier message already found —
            // `?? undefined` leaves that column untouched rather than
            // nulling it back out.
            leadId: match.leadId ?? undefined,
            patientId: match.patientId ?? undefined,
            contactPhone,
            lastMessageAt: sentAt,
            messageCount: { increment: 1 },
          },
        });

        await tx.message.create({
          data: {
            clinicId,
            conversationId: conversation.id,
            externalId: msg.messageId,
            direction: msg.direction === "inbound" ? "INBOUND" : "OUTBOUND",
            // Wazzup's payload gives no way yet to map its own sender
            // identity back to this app's own `User` rows — left unset
            // rather than guessed.
            authorAgentId: null,
            body: msg.text ?? null,
            mediaKey: msg.mediaUrl ? mockMediaKey(clinicId, msg.messageId) : null,
            mediaMime: msg.mediaMimeType ?? null,
            sentAt,
            deliveredAt: msg.deliveredAt ? parseSentAt(msg.deliveredAt) : null,
            readAt: msg.readAt ? parseSentAt(msg.readAt) : null,
            raw: msg as object,
          },
        });
      });
    } catch (err) {
      // A raced redelivery landing between the `findUnique` above and this
      // transaction's own `create` hits the same unique constraint — same
      // "already recorded by the other request" handling Task 3.3a's own
      // webhook route gives its IngestedLead `create`.
      if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") continue;
      throw err;
    }
  }
}
