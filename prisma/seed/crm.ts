import type { Prisma, SourceKind, StageKind } from "@prisma/client";
import { prisma } from "../../lib/db";

interface TeamSeed {
  name: string;
  locale: string;
}

interface SourceSeed {
  name: string;
  kind: SourceKind;
}

interface StageSeed {
  name: string;
  kind: StageKind;
  staleAfterDays: number | null;
  color: string;
}

const TEAMS: TeamSeed[] = [
  { name: "English", locale: "en" },
  { name: "German", locale: "de" },
  { name: "Turkish", locale: "tr" },
  { name: "Arabic", locale: "ar" },
  { name: "French", locale: "fr" },
  { name: "Call Centre", locale: "tr" },
];

const SOURCES: SourceSeed[] = [
  { name: "Web Site", kind: "WEBSITE" },
  { name: "Meta Lead", kind: "CAMPAIGN" },
  { name: "Facebook Ads", kind: "CAMPAIGN" },
  { name: "KÖLN EVENT", kind: "CAMPAIGN" },
  { name: "WhatsApp", kind: "CHANNEL" },
  { name: "E-Mail", kind: "CHANNEL" },
  { name: "Chat", kind: "CHANNEL" },
  { name: "Reference", kind: "REFERRAL" },
  { name: "Old Data", kind: "MANUAL" },
  { name: "Manual entry", kind: "MANUAL" },
];

// Distinct, professional SaaS-style hex colors assigned by stage meaning:
// blue at entry, a blue -> indigo -> violet -> amber/orange progression
// through the active follow-up/negotiation stages (roughly tracking how
// far along a lead is), green for won, gray for lost/discarded.
const STAGES: StageSeed[] = [
  { name: "New", kind: "NEW", staleAfterDays: 1, color: "#3B82F6" },
  { name: "First contact", kind: "ACTIVE", staleAfterDays: 2, color: "#0EA5E9" },
  { name: "Second contact", kind: "ACTIVE", staleAfterDays: 3, color: "#06B6D4" },
  { name: "Third contact", kind: "ACTIVE", staleAfterDays: 5, color: "#14B8A6" },
  { name: "Pre-evaluation / awaiting X-ray", kind: "ACTIVE", staleAfterDays: 3, color: "#6366F1" },
  { name: "Treatment & price planning", kind: "ACTIVE", staleAfterDays: 2, color: "#8B5CF6" },
  { name: "Offer sent — awaiting decision", kind: "ACTIVE", staleAfterDays: 7, color: "#A855F7" },
  { name: "Negotiation", kind: "ACTIVE", staleAfterDays: 3, color: "#F97316" },
  { name: "On hold / undecided", kind: "ACTIVE", staleAfterDays: 30, color: "#64748B" },
  { name: "Confirmed patient", kind: "WON", staleAfterDays: null, color: "#22C55E" },
  { name: "Treatment completed", kind: "WON", staleAfterDays: null, color: "#10B981" },
  { name: "Lost / not confirmed", kind: "LOST", staleAfterDays: null, color: "#6B7280" },
  { name: "Not suitable", kind: "LOST", staleAfterDays: null, color: "#78716C" },
  { name: "Invalid lead", kind: "DISCARDED", staleAfterDays: null, color: "#334155" },
];

/**
 * Idempotent CRM reference-data seed for one clinic. Every row is upserted
 * on its `[clinicId, name]` unique key, so re-running this (e.g. after
 * adding an entry to one of the lists above) updates existing rows in
 * place instead of duplicating them. `sortOrder` is written from each
 * array's own position, so display order always matches the lists above.
 * Pass a transaction client as `db` to run it inside a larger transaction.
 */
export async function seedCrm(clinicId: string, db: Prisma.TransactionClient = prisma): Promise<void> {
  for (const [index, team] of TEAMS.entries()) {
    await db.team.upsert({
      where: { clinicId_name: { clinicId, name: team.name } },
      update: { locale: team.locale, sortOrder: index },
      create: { clinicId, name: team.name, locale: team.locale, sortOrder: index },
    });
  }

  for (const [index, source] of SOURCES.entries()) {
    await db.source.upsert({
      where: { clinicId_name: { clinicId, name: source.name } },
      update: { kind: source.kind, sortOrder: index },
      create: { clinicId, name: source.name, kind: source.kind, sortOrder: index },
    });
  }

  for (const [index, stage] of STAGES.entries()) {
    await db.stage.upsert({
      where: { clinicId_name: { clinicId, name: stage.name } },
      update: {
        kind: stage.kind,
        color: stage.color,
        staleAfterDays: stage.staleAfterDays,
        sortOrder: index,
      },
      create: {
        clinicId,
        name: stage.name,
        kind: stage.kind,
        color: stage.color,
        staleAfterDays: stage.staleAfterDays,
        sortOrder: index,
      },
    });
  }
}
