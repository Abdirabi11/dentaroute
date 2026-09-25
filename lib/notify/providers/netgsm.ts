import { requireEnv, sendRequest, toBareDigits, type ProviderResult } from "./types";

/* -------------------------------------------------------------------------
 * Task 4.4c — SMS via Netgsm's REST v2 API (POST /sms/rest/v2/send, HTTP
 * Basic auth). Request/response shape taken from Netgsm's own official JS
 * SDK (@netgsm/sms). `NETGSM_SENDER_TITLE` is the registered sender title
 * (msgheader) — Netgsm rejects sends from an unregistered one with code 40.
 * ---------------------------------------------------------------------- */

const NETGSM_SEND_URL = "https://api.netgsm.com.tr/sms/rest/v2/send";

/** Netgsm's documented /send result codes — anything but "00" is a rejection. */
const NETGSM_ERRORS: Record<string, string> = {
  "20": "Message text error or over the maximum length",
  "30": "Invalid credentials or API access not permitted from this IP",
  "40": "Sender title (msgheader) is not registered",
  "50": "IYS-controlled sends are not enabled for this account",
  "51": "No IYS brand code registered for this account",
  "70": "Invalid or missing parameter",
  "80": "Sending rate limit exceeded",
  "85": "Duplicate-send rate limit exceeded",
};

interface NetgsmSendResponse {
  code?: string;
  jobid?: string;
  description?: string;
}

export async function sendViaSms(to: string, body: string): Promise<ProviderResult> {
  const usercode = requireEnv("NETGSM_USERCODE");
  const password = requireEnv("NETGSM_PASSWORD");
  const msgheader = requireEnv("NETGSM_SENDER_TITLE");

  const response = await sendRequest(NETGSM_SEND_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${Buffer.from(`${usercode}:${password}`).toString("base64")}`,
    },
    body: JSON.stringify({
      msgheader,
      // "TR" allows Turkish characters (ğ, ş, ı…) instead of transliterating them.
      encoding: "TR",
      // "0" = informational (non-commercial) message, outside IYS filtering.
      // Marketing SMS would need IYS ("11"/"12") — not sent through here yet.
      iysfilter: "0",
      messages: [{ msg: body, no: toBareDigits(to) }],
    }),
  });

  // Netgsm reports rejections as HTTP 406 with a JSON `code`, so read the
  // body before deciding on `response.ok`.
  const payload = (await response.json().catch(() => ({}))) as NetgsmSendResponse;

  if (payload.code === "00" && payload.jobid) {
    return { ok: true, providerRef: payload.jobid };
  }
  const reason = (payload.code && NETGSM_ERRORS[payload.code]) ?? payload.description ?? `HTTP ${response.status}`;
  return { ok: false, reason: `Netgsm ${payload.code ?? "error"}: ${reason}` };
}
