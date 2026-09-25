import nodemailer, { type Transporter } from "nodemailer";
import { AmbiguousSendError, requireEnv, type ProviderResult } from "./types";

/* -------------------------------------------------------------------------
 * Task 4.4b — email over plain SMTP via nodemailer. Provider-agnostic on
 * purpose: Resend, Postmark and most transactional providers all expose an
 * SMTP relay, so switching provider is an env change, not a code change.
 * Bounce/complaint webhooks (the rest of 4.4b) are provider-specific and not
 * built yet.
 * ---------------------------------------------------------------------- */

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (!transporter) {
    const port = Number(requireEnv("SMTP_PORT"));
    transporter = nodemailer.createTransport({
      host: requireEnv("SMTP_HOST"),
      port,
      // 465 is implicit TLS; 587/25 upgrade via STARTTLS.
      secure: port === 465,
      auth: { user: requireEnv("SMTP_USER"), pass: requireEnv("SMTP_PASS") },
    });
  }
  return transporter;
}

export async function sendViaEmail(to: string, subject: string, body: string): Promise<ProviderResult> {
  const from = requireEnv("SMTP_FROM");
  let info;
  try {
    info = await getTransporter().sendMail({ from, to, subject, text: body });
  } catch (err) {
    // An SMTP reply code, a failed login or a refused connection means the
    // message was definitely not accepted; anything else (socket dropped or
    // timed out mid-transaction) leaves delivery unknown.
    const { code, responseCode } = err as { code?: string; responseCode?: number };
    if (responseCode || code === "EAUTH" || code === "ECONNECTION" || code === "EENVELOPE") {
      return { ok: false, reason: `SMTP send failed: ${err instanceof Error ? err.message : String(err)}` };
    }
    throw new AmbiguousSendError(`SMTP delivery unknown: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (info.rejected.length > 0) {
    return { ok: false, reason: `SMTP rejected recipient: ${info.response}` };
  }
  return { ok: true, providerRef: info.messageId };
}
