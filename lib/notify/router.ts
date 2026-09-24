import type { ConsentPurpose, ContactConsent, OutboundMessage } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendViaEmail } from "./providers/email";
import { sendViaSms } from "./providers/netgsm";
import type { ProviderResult } from "./providers/types";
import { sendViaWhatsApp } from "./providers/wazzup";
import { renderTemplate } from "./templates";

/* -------------------------------------------------------------------------
 * Task 4.4 — the Notification Router (plan-phase4.md §4.4). One entry point
 * for every outbound message, whatever the channel: resolve the channel
 * order, check consent, try each channel in turn, and write an
 * `OutboundMessage` row for every attempt — one cost ledger across all
 * channels.
 *
 * Fallback, not broadcast: the first channel that actually sends wins and
 * the rest are never tried, so a patient is never charged for (or annoyed
 * by) the same message on three channels.
 *
 * Each channel is a `MessagingProvider` backed by a real integration in
 * ./providers (Wazzup, Netgsm, SMTP), so adding a fourth channel touches
 * one provider file and one entry in `PROVIDERS`, not the routing logic.
 * ---------------------------------------------------------------------- */

export type Channel = "whatsapp" | "sms" | "email";

export interface NotificationRequest {
  clinicId: string;
  patientId?: string;
  leadId?: string;
  templateKey: string;
  locale: string;
  variables: Record<string, string>;
  attachments?: { storageKey: string; fileName: string }[];
  purpose: ConsentPurpose;
  /// Ordered. First channel that is permitted and configured wins.
  preferredChannels?: Channel[];
  urgency: "low" | "normal" | "high";
}

/** The clinic default fallback chain from plan-phase4.md §4.4. A per-patient
 * stored preference slots in between `preferredChannels` and this default
 * once `Patient` has a column for it — it doesn't today. */
export const DEFAULT_CHANNELS: readonly Channel[] = ["whatsapp", "sms", "email"];

interface OutgoingMessage {
  to: string;
  subject: string;
  body: string;
  attachmentKeys: string[];
}

interface MessagingProvider {
  send(message: OutgoingMessage): Promise<ProviderResult>;
}

// Attachments aren't passed on: per §4.4, messages link into the portal
// rather than attaching the PDF, so access stays revocable.
const PROVIDERS: Record<Channel, MessagingProvider> = {
  whatsapp: { send: (m) => sendViaWhatsApp(m.to, m.body) },
  sms: { send: (m) => sendViaSms(m.to, m.body) },
  email: { send: (m) => sendViaEmail(m.to, m.subject, m.body) },
};

interface RecipientAddresses {
  phone: string | null;
  email: string | null;
}

function addressFor(channel: Channel, recipient: RecipientAddresses): string | null {
  return channel === "email" ? recipient.email : recipient.phone;
}

/** Patient first (the canonical record once a lead converts), lead as the
 * fallback. Always clinic-scoped — a patient/lead id from another tenant
 * resolves to nothing rather than leaking that tenant's contact details. */
async function resolveRecipient(req: NotificationRequest): Promise<RecipientAddresses> {
  if (req.patientId) {
    const patient = await prisma.patient.findFirst({
      where: { id: req.patientId, clinicId: req.clinicId },
      select: { phoneE164: true, phone: true, phoneInvalid: true, email: true },
    });
    if (patient) {
      return {
        phone: patient.phoneInvalid ? null : (patient.phoneE164 ?? patient.phone),
        email: patient.email,
      };
    }
  }
  if (req.leadId) {
    const lead = await prisma.lead.findFirst({
      where: { id: req.leadId, clinicId: req.clinicId },
      select: { phoneE164: true, phoneInvalid: true, email: true },
    });
    if (lead) {
      return { phone: lead.phoneInvalid ? null : lead.phoneE164, email: lead.email };
    }
  }
  return { phone: null, email: null };
}

/** The consent record that currently governs a channel + purpose: the one
 * with the latest grant-or-revoke timestamp. */
function effectiveConsent(consents: ContactConsent[], channel: Channel, purpose: ConsentPurpose): ContactConsent | undefined {
  const eventTime = (c: ContactConsent) => Math.max(c.grantedAt?.getTime() ?? 0, c.revokedAt?.getTime() ?? 0);
  return consents
    .filter((c) => c.channel === channel && c.purpose === purpose)
    .sort((a, b) => eventTime(b) - eventTime(a))[0];
}

/** plan-phase4.md §4.4 guard rail: MARKETING requires an explicit, current
 * opt-in; SERVICE/REMINDER don't need one, but a revocation is honoured for
 * every purpose. */
function isPermitted(consent: ContactConsent | undefined, purpose: ConsentPurpose): boolean {
  if (!consent) return purpose !== "MARKETING";
  return consent.granted && consent.revokedAt === null;
}

/**
 * Tries each permitted channel in order until one sends. Returns every
 * `OutboundMessage` written, in attempt order — the last one is `SENT` if
 * any channel succeeded. Channels with no address on file are skipped
 * without a row (there is no `toAddress` to record); channels blocked by
 * consent get a `BLOCKED_BY_CONSENT` row, and failed sends a `FAILED` row,
 * before falling through to the next channel.
 */
export async function notify(req: NotificationRequest): Promise<OutboundMessage[]> {
  const channels = [...new Set(req.preferredChannels ?? DEFAULT_CHANNELS)];
  const recipient = await resolveRecipient(req);

  const consentOwner = req.patientId ? { patientId: req.patientId } : req.leadId ? { leadId: req.leadId } : null;
  const consents = consentOwner
    ? await prisma.contactConsent.findMany({ where: { clinicId: req.clinicId, purpose: req.purpose, ...consentOwner } })
    : [];

  // Rendered before any send, so a missing template/variable fails the
  // whole request loudly instead of reaching a patient half-filled.
  const { subject, body } = renderTemplate(req.templateKey, req.locale, req.variables);
  const attachmentKeys = (req.attachments ?? []).map((a) => a.storageKey);
  const attempts: OutboundMessage[] = [];

  for (const channel of channels) {
    const toAddress = addressFor(channel, recipient);
    if (!toAddress) continue;

    const base = {
      clinicId: req.clinicId,
      channel,
      patientId: req.patientId ?? null,
      leadId: req.leadId ?? null,
      locale: req.locale,
      toAddress,
      body,
      attachmentKeys,
    };

    if (!isPermitted(effectiveConsent(consents, channel, req.purpose), req.purpose)) {
      attempts.push(
        await prisma.outboundMessage.create({
          data: { ...base, status: "BLOCKED_BY_CONSENT", failureReason: `No ${req.purpose} consent for ${channel}` },
        }),
      );
      continue;
    }

    // QUEUED first, then the send — so a crash mid-send still leaves a
    // ledger row behind rather than an untracked (possibly billed) send.
    const queued = await prisma.outboundMessage.create({ data: { ...base, status: "QUEUED" } });

    let result: ProviderResult;
    try {
      result = await PROVIDERS[channel].send({ to: toAddress, subject, body, attachmentKeys });
    } catch (err) {
      result = { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }

    const settled = await prisma.outboundMessage.update({
      where: { id: queued.id },
      data: result.ok
        ? {
            status: "SENT",
            sentAt: new Date(),
            providerRef: result.providerRef,
            costMinor: result.costMinor ?? null,
            costCurrency: result.costCurrency ?? null,
          }
        : { status: "FAILED", failureReason: result.reason },
    });
    attempts.push(settled);

    if (result.ok) break;
  }

  return attempts;
}
