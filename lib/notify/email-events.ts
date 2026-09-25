import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.4b — email delivery events (plan-phase4.md §4.4 providers +
 * content rules):
 * - hard bounce → the address is marked invalid on every patient/lead that
 *   uses it, so the router never emails it again (no retries), and the
 *   matching `OutboundMessage` (when the provider ref is known) is FAILED;
 * - unsubscribe / spam complaint → a MARKETING revocation is written to
 *   `ContactConsent` for each patient/lead with that address, which the
 *   router's consent check honours on the next marketing send;
 * - soft bounce → acknowledged, nothing changes (transient).
 *
 * Revocations are appended as new rows, never edits of old ones — the
 * consent history stays auditable, and the router already reads the most
 * recent grant/revocation.
 * ---------------------------------------------------------------------- */

export type EmailEventType = "hard_bounce" | "soft_bounce" | "complaint" | "unsubscribe";

export interface EmailEvent {
  type: EmailEventType;
  email: string;
  occurredAt?: Date;
  /** The provider's message id, when known — matched to `OutboundMessage.providerRef`. */
  providerRef?: string;
}

export interface EmailEventResult {
  type: EmailEventType;
  patientsMatched: number;
  leadsMatched: number;
  consentsRevoked: number;
  markedInvalid: number;
}

export async function processEmailEvent(event: EmailEvent): Promise<EmailEventResult> {
  const email = event.email.trim();
  const occurredAt = event.occurredAt ?? new Date();
  const match = { email: { equals: email, mode: "insensitive" as const } };

  const [patients, leads] = await Promise.all([
    prisma.patient.findMany({ where: { ...match, deletedAt: null }, select: { id: true, clinicId: true } }),
    prisma.lead.findMany({ where: match, select: { id: true, clinicId: true } }),
  ]);
  const result: EmailEventResult = { type: event.type, patientsMatched: patients.length, leadsMatched: leads.length, consentsRevoked: 0, markedInvalid: 0 };

  if (event.type === "hard_bounce") {
    const [p, l] = await prisma.$transaction([
      prisma.patient.updateMany({ where: { id: { in: patients.map((x) => x.id) } }, data: { emailInvalid: true } }),
      prisma.lead.updateMany({ where: { id: { in: leads.map((x) => x.id) } }, data: { emailInvalid: true } }),
      ...(event.providerRef
        ? [prisma.outboundMessage.updateMany({ where: { channel: "email", providerRef: event.providerRef }, data: { status: "FAILED", failureReason: "Hard bounce" } })]
        : []),
    ]);
    result.markedInvalid = p.count + l.count;
  }

  if (event.type === "unsubscribe" || event.type === "complaint") {
    const evidence = { event: event.type, providerRef: event.providerRef ?? null, email, occurredAt: occurredAt.toISOString() };
    const rows = [
      ...patients.map((p) => ({ clinicId: p.clinicId, patientId: p.id })),
      ...leads.map((l) => ({ clinicId: l.clinicId, leadId: l.id })),
    ].map((owner) => ({
      ...owner,
      channel: "email",
      purpose: "MARKETING" as const,
      granted: false,
      source: event.type === "complaint" ? "email_complaint" : "email_unsubscribe",
      evidence,
      revokedAt: occurredAt,
    }));
    if (rows.length > 0) {
      result.consentsRevoked = (await prisma.contactConsent.createMany({ data: rows })).count;
    }
  }

  return result;
}
