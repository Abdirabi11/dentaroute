import type { AdAccount, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";
import { startAssignmentClock } from "@/lib/services/sla";
import { ensureLeadPatient } from "@/lib/services/leads";
import type { NormalizedLead } from "./types";

/* -------------------------------------------------------------------------
 * Task 3.3c — turns a channel-agnostic `NormalizedLead` (produced by any
 * `LeadIngestionAdapter`, not just Meta's) into a real `Lead` row: phone
 * dedup against `Patient`/`Lead`, routing defaults, attribution, and the
 * qualifying-answer promotion Task 3.3d asks for.
 * ---------------------------------------------------------------------- */

// Meta doesn't standardize custom-question field keys across a clinic's
// own form — same caveat lib/ingestion/meta-adapter.ts's own
// FULL_NAME_KEYS/EMAIL_KEYS/etc. already carry. These are best-effort
// substring hints, not exact keys, and should be tuned against this
// clinic's actual connected form once one exists.
const TREATMENT_INTEREST_KEY_HINTS = ["treatment"];
const URGENCY_KEY_HINTS = ["urgen", "soon", "when"];
const XRAY_KEY_HINTS = ["xray", "x-ray", "x_ray"];

interface QualifyingAnswers {
  treatmentInterest?: string;
  urgency?: string;
  hasXray?: boolean;
}

/**
 * Task 3.3d, Step 1.5 — promotes the three specific questionnaire fields
 * plan-phase3.md §3.3 names out of the raw answer array. `hasXray` is
 * derived as "does the matched answer's value start with an affirmative"
 * (matching the plan's own example value, `"yes,_i_have_a_panoramic_x-ray"`)
 * — `undefined` (not `false`) when no x-ray question was found at all, so
 * "never asked" stays distinguishable from "asked and said no."
 *
 * Each answer is checked against all three hint sets *before* anything is
 * assigned, and one that matches more than one category (e.g. a real-world
 * key like `"how_soon_are_you_looking_to_get_treatment"`, which contains
 * both "soon" and "treatment") is skipped entirely for every category —
 * caught by this file's own smoke test, which planted exactly that key and
 * got it silently mis-assigned to `treatmentInterest` under a naive
 * first-hint-wins scan. Leaving an ambiguous field unset is always safer
 * than guessing which question it actually was; a wrong guess would
 * corrupt a field this clinic never even had a matching answer for.
 */
function extractQualifyingAnswers(answers: NormalizedLead["answers"]): QualifyingAnswers {
  let treatmentInterest: string | undefined;
  let urgency: string | undefined;
  let xrayAnswer: string | undefined;

  for (const answer of answers) {
    const key = answer.key.toLowerCase();
    const matchesTreatment = TREATMENT_INTEREST_KEY_HINTS.some((hint) => key.includes(hint));
    const matchesUrgency = URGENCY_KEY_HINTS.some((hint) => key.includes(hint));
    const matchesXray = XRAY_KEY_HINTS.some((hint) => key.includes(hint));
    const matchCount = [matchesTreatment, matchesUrgency, matchesXray].filter(Boolean).length;
    if (matchCount !== 1) continue;

    if (matchesTreatment) treatmentInterest ??= answer.value;
    else if (matchesUrgency) urgency ??= answer.value;
    else if (matchesXray) xrayAnswer ??= answer.value;
  }

  const hasXray = xrayAnswer !== undefined ? /^yes/i.test(xrayAnswer.trim()) : undefined;

  return { treatmentInterest, urgency, hasXray };
}

function parsePipeDelimited(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const segments = value
    .split("|")
    .map((segment) => segment.trim())
    .filter(Boolean);
  return segments.length > 0 ? segments : undefined;
}

/** Task 3.3c, Step 1.4 — "parse pipe-delimited strings from campaignName
 * and adsetName into a structured JSON array of strings." Kept as one
 * object with a key per source string (not a single flattened array) so
 * an admin filtering by a segment can still tell whether it came from the
 * campaign or the ad set name. `undefined` (the whole field left unset on
 * `LeadAttribution.parsed`) when neither name is pipe-delimited at all —
 * most campaigns won't use this naming convention, and an empty `{}`
 * would be indistinguishable from "not parsed yet" on read. */
function buildParsedAttribution(attribution: NormalizedLead["attribution"]): Prisma.InputJsonValue | undefined {
  const campaignName = parsePipeDelimited(attribution.campaignName);
  const adsetName = parsePipeDelimited(attribution.adsetName);
  if (!campaignName && !adsetName) return undefined;
  return { campaignName, adsetName } as Prisma.InputJsonValue;
}

/** `AdAccount.defaultTeamId`/`defaultAgentId`/`defaultSourceId` are plain
 * pointer strings, same "no formal `@relation`" convention `Patient.
 * mergedIntoId` established — never trusted blindly here: each is
 * re-verified to actually belong to `clinicId` before use, since nothing
 * enforced that at write time (there's no AdAccount management UI yet). */
async function resolveTeamId(
  tx: Prisma.TransactionClient,
  clinicId: string,
  adAccount: AdAccount,
  countryCode: string | undefined,
): Promise<string | undefined> {
  if (adAccount.defaultTeamId) {
    const team = await tx.team.findUnique({ where: { id: adAccount.defaultTeamId }, select: { clinicId: true } });
    if (team?.clinicId === clinicId) return adAccount.defaultTeamId;
  }

  // plan-phase3.md §3.3's own "then CountrySetting" fallback —
  // `CountrySetting` only carries a team default (no source/agent
  // equivalent exists on that model), so this tier applies to `teamId`
  // alone; `resolveAgentId`/`resolveSourceId` below have no country tier.
  if (countryCode) {
    const countrySetting = await tx.countrySetting.findUnique({
      where: { clinicId_code: { clinicId, code: countryCode.toUpperCase() } },
    });
    if (countrySetting?.defaultTeamId) {
      const team = await tx.team.findUnique({ where: { id: countrySetting.defaultTeamId }, select: { clinicId: true } });
      if (team?.clinicId === clinicId) return countrySetting.defaultTeamId;
    }
  }

  return undefined; // genuinely fine to leave unassigned — Lead.teamId is nullable.
}

async function resolveAgentId(tx: Prisma.TransactionClient, clinicId: string, adAccount: AdAccount): Promise<string | undefined> {
  if (adAccount.defaultAgentId) {
    const user = await tx.user.findUnique({ where: { id: adAccount.defaultAgentId }, select: { clinicId: true } });
    if (user?.clinicId === clinicId) return adAccount.defaultAgentId;
  }
  return undefined; // Lead.assignedToId is nullable — "leave unassigned" is a real, supported state.
}

/**
 * Unlike team/agent, `Lead.sourceId` is `NOT NULL` — plan-phase3.md
 * §3.3's own routing rule ("if not, leave unassigned") isn't actually
 * achievable for this one field, and there's no `CountrySetting` source
 * default to fall back to either (that model only has `defaultTeamId`).
 * Falls back to the clinic's own earliest-configured active `Source` purely
 * to satisfy the column constraint — a clinic running real ad ingestion
 * should configure `AdAccount.defaultSourceId` explicitly rather than
 * relying on this picking the "correct" source by accident.
 */
async function resolveSourceId(tx: Prisma.TransactionClient, clinicId: string, adAccount: AdAccount): Promise<string> {
  if (adAccount.defaultSourceId) {
    const source = await tx.source.findUnique({ where: { id: adAccount.defaultSourceId }, select: { clinicId: true } });
    if (source?.clinicId === clinicId) return adAccount.defaultSourceId;
  }

  const fallback = await tx.source.findFirst({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
  if (!fallback) throw new Error("No active Source configured for this clinic — cannot route an ingested lead");
  return fallback.id;
}

export interface ProcessHydratedLeadResult {
  leadId: string;
  /** True when this ingestion attached to a `Lead` that already existed
   * for this phone number, rather than creating a new one. */
  reusedExistingLead: boolean;
}

/**
 * Task 3.3c — turns one hydrated, normalized ad lead into a real `Lead`
 * (or attaches to an existing one). Single `$transaction`: the routing
 * lookups, the `Lead` + nested `LeadAttribution` create, and the
 * `IngestedLead`/`AdAccount` bookkeeping all succeed or fail together, so
 * a crash partway through never leaves an `IngestedLead` stuck at
 * `HYDRATING` with a `Lead` that silently exists (or vice versa).
 */
export async function processHydratedLead(
  clinicId: string,
  adAccountId: string,
  ingestedLeadId: string,
  normalizedLead: NormalizedLead,
): Promise<ProcessHydratedLeadResult> {
  return prisma.$transaction(async (tx) => {
    const adAccount = await tx.adAccount.findUnique({ where: { id: adAccountId } });
    if (!adAccount || adAccount.clinicId !== clinicId) throw new Error("AdAccount not found");

    const parsedPhone = normalizedLead.phoneRaw ? parsePhone(normalizedLead.phoneRaw) : null;
    const phoneE164 = parsedPhone?.e164 ?? null;

    // plan-phase3.md §3.3's own rule: "existing phoneE164 -> attach the
    // new enquiry to the existing patient rather than creating a
    // duplicate. Phase 1's matcher already does this" — same exact-match
    // lookup lib/services/leads.ts's `findPatientMatchesForAttributes`
    // already performs for the manual-conversion flow.
    const existingPatient = phoneE164 ? await tx.patient.findFirst({ where: { clinicId, phoneE164, deletedAt: null } }) : null;

    // `Lead.@@unique([clinicId, phoneE164])` means a second Lead can never
    // be created for a phone that already has one — the plan's own
    // webhook-flow pseudocode says "find-or-create Lead," not just
    // "find-or-create Patient." An already-existing Lead for this phone
    // simply gets this `IngestedLead` linked to it; its stage/attribution
    // are left exactly as they are, not overwritten by a second inbound
    // enquiry for the same person.
    const existingLead = phoneE164 ? await tx.lead.findUnique({ where: { clinicId_phoneE164: { clinicId, phoneE164 } } }) : null;

    if (existingLead) {
      await tx.ingestedLead.update({
        where: { id: ingestedLeadId },
        data: { status: "CONVERTED", leadId: existingLead.id, processedAt: new Date() },
      });
      await tx.adAccount.update({ where: { id: adAccountId }, data: { lastLeadAt: new Date() } });
      return { leadId: existingLead.id, reusedExistingLead: true };
    }

    const [teamId, assignedToId, sourceId] = await Promise.all([
      resolveTeamId(tx, clinicId, adAccount, normalizedLead.countryCode),
      resolveAgentId(tx, clinicId, adAccount),
      resolveSourceId(tx, clinicId, adAccount),
    ]);

    const newStage = await tx.stage.findFirst({ where: { clinicId, kind: "NEW", isActive: true }, orderBy: { sortOrder: "asc" } });
    if (!newStage) throw new Error("No active NEW-kind stage configured for this clinic — cannot route an ingested lead");

    const { treatmentInterest, urgency, hasXray } = extractQualifyingAnswers(normalizedLead.answers);

    const lead = await tx.lead.create({
      data: {
        clinicId,
        patientId: existingPatient?.id,
        teamId,
        assignedToId,
        stageId: newStage.id,
        sourceId,
        fullName: normalizedLead.fullName,
        phoneRaw: normalizedLead.phoneRaw ?? "",
        phoneE164: phoneE164 ?? undefined,
        phoneCountry: parsedPhone?.country ?? undefined,
        phoneInvalid: normalizedLead.phoneRaw ? !parsedPhone?.valid : false,
        email: normalizedLead.email,
        country: normalizedLead.countryCode,
        treatmentInterest,
        urgency,
        hasXray,
        attribution: {
          create: {
            channel: normalizedLead.attribution.channel,
            platform: normalizedLead.attribution.platform,
            campaignId: normalizedLead.attribution.campaignId,
            campaignName: normalizedLead.attribution.campaignName,
            adsetId: normalizedLead.attribution.adsetId,
            adsetName: normalizedLead.attribution.adsetName,
            adId: normalizedLead.attribution.adId,
            adName: normalizedLead.attribution.adName,
            formId: normalizedLead.attribution.formId,
            formName: normalizedLead.attribution.formName,
            isOrganic: normalizedLead.attribution.isOrganic ?? false,
            clickId: normalizedLead.attribution.clickId,
            clickIdKind: normalizedLead.attribution.clickIdKind,
            parsed: buildParsedAttribution(normalizedLead.attribution),
          },
        },
      },
    });

    // Every lead has a patient record behind it (linked to `existingPatient`
    // above when the phone already matched one).
    await ensureLeadPatient(tx, lead.id);

    // SLA: a routed ad lead starts its agent's first-contact clock.
    if (assignedToId) await startAssignmentClock(tx, lead.id, assignedToId);

    await tx.ingestedLead.update({
      where: { id: ingestedLeadId },
      data: { status: "CONVERTED", leadId: lead.id, processedAt: new Date() },
    });
    await tx.adAccount.update({ where: { id: adAccountId }, data: { lastLeadAt: new Date() } });

    return { leadId: lead.id, reusedExistingLead: false };
  });
}
