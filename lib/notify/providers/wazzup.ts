import { requireEnv, sendRequest, toBareDigits, type ProviderResult } from "./types";

/* -------------------------------------------------------------------------
 * Task 4.4 — WhatsApp via Wazzup's v3 send API (POST /v3/message, Bearer
 * auth). Unlike an agent reply (lib/services/wazzup-client.ts), an
 * automated send has no existing conversation to take a channel from, so
 * the clinic's WhatsApp channel comes from `WAZZUP_CHANNEL_ID` and the chat
 * is addressed by the recipient's phone number.
 *
 * The route is not idempotent on Wazzup's side — a retried request sends
 * the message again — which is why the router calls this at most once per
 * `OutboundMessage` row.
 * ---------------------------------------------------------------------- */

const WAZZUP_SEND_URL = "https://api.wazzup24.com/v3/message";

interface WazzupSendResponse {
  messageId?: string;
  error?: string;
  description?: string;
}

export async function sendViaWhatsApp(to: string, body: string): Promise<ProviderResult> {
  const apiKey = requireEnv("WAZZUP_API_KEY");
  const channelId = requireEnv("WAZZUP_CHANNEL_ID");

  const response = await sendRequest(WAZZUP_SEND_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      channelId,
      chatType: "whatsapp",
      chatId: toBareDigits(to),
      text: body,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as WazzupSendResponse;

  // A 2xx means Wazzup accepted the message — success even if the body
  // lacks a `messageId`. Treating that as a failure would fall back to SMS
  // and deliver the same message twice.
  if (response.ok) {
    return { ok: true, providerRef: payload.messageId ?? `wazzup-${crypto.randomUUID()}` };
  }
  return {
    ok: false,
    reason: `Wazzup ${response.status}: ${payload.description ?? payload.error ?? "send rejected"}`,
  };
}
