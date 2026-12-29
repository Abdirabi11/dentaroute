import type { Conversation, Message } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isDemoClinic } from "@/lib/demo";
import { markLeadTouched } from "@/lib/services/sla";

/* -------------------------------------------------------------------------
 * Phase 4.1 — the outbound half of the Wazzup integration: an agent
 * replying to a lead/patient from inside this app instead of Wazzup's own
 * dashboard. Mirrors lib/ingestion/wazzup-processor.ts's own "no confirmed
 * real payload" caveat for the inbound side — Wazzup's actual send-message
 * endpoint/response shape should be verified against their docs (or a live
 * account) before this goes to production; WAZZUP_SEND_URL and
 * WazzupSendResponse below are this client's own best-guess contract, not a
 * verified one.
 * ---------------------------------------------------------------------- */

const WAZZUP_SEND_URL = "https://api.wazzup24.com/v3/messages";

interface WazzupSendResponse {
  messageId?: string;
}

/** The actual provider call. Throws on a missing key or a non-2xx response. */
async function postToWazzup(conversation: Conversation, text: string): Promise<WazzupSendResponse> {
  const apiKey = process.env.WAZZUP_API_KEY;
  if (!apiKey) {
    throw new Error("WhatsApp sending is not configured");
  }

  const response = await fetch(WAZZUP_SEND_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      channelId: conversation.channel,
      chatId: conversation.externalId,
      chatType: "whatsapp",
      text,
    }),
  });

  if (!response.ok) {
    throw new Error(`WhatsApp send failed (status ${response.status})`);
  }

  return (await response.json().catch(() => ({}))) as WazzupSendResponse;
}

/**
 * Sends one outbound WhatsApp message through Wazzup and records it as a
 * `Message` row, same "the send and the record must agree" contract
 * `processWazzupWebhook` (lib/ingestion/wazzup-processor.ts) keeps for the
 * inbound direction. Throws on a missing/wrong-clinic conversation, a
 * missing `WAZZUP_API_KEY`, or a non-2xx response — the caller
 * (`sendOutboundMessage`, app/actions/messages.ts, via `createSafeAction`)
 * folds any of these into the same `{ error }` shape every other action
 * already returns, so this never needs its own try/catch at the call site.
 */
export async function sendWhatsAppMessage(clinicId: string, agentId: string, conversationId: string, text: string): Promise<Message> {
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new Error("Conversation not found");
  }

  // The demo clinic never reaches Wazzup: the reply is only recorded, so
  // the conversation still behaves as if it had been sent.
  const payload: WazzupSendResponse = isDemoClinic(clinicId)
    ? { messageId: `demo-${crypto.randomUUID()}` }
    : await postToWazzup(conversation, text);
  // No confirmed real response shape (see this file's own header note) —
  // falls back to a synthetic id so `@@unique([clinicId, externalId])`
  // still has something real to key on when the mocked endpoint returns
  // none.
  const externalId = payload.messageId ?? `wazzup-out-${conversationId}-${Date.now()}`;
  const sentAt = new Date();

  const [message] = await prisma.$transaction([
    prisma.message.create({
      data: {
        clinicId,
        conversationId,
        externalId,
        direction: "OUTBOUND",
        authorAgentId: agentId,
        body: text,
        sentAt,
        raw: payload as object,
      },
    }),
    prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: sentAt, messageCount: { increment: 1 } },
    }),
  ]);

  // An agent's WhatsApp reply is contact: it stops the lead's SLA clock.
  if (conversation.leadId) {
    const leadId = conversation.leadId;
    await prisma.$transaction((tx) => markLeadTouched(tx, leadId));
  }

  return message;
}
