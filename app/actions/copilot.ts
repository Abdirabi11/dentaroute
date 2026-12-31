"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import type { CopilotRunStatus, KnowledgeSourceKind } from "@prisma/client";
import { getDemoFallback } from "@/lib/ai/demo-fallback";
import { checkCopilotLimits } from "@/lib/ai/rate-limit";
import { isDemoClinic } from "@/lib/demo";
import { createSafeAction } from "@/lib/safe-action";
import { applyExtraction as applyExtractionService, type IntakeResult, runIntake as runIntakeService } from "@/lib/services/copilot";
import { requireSessionUser } from "@/lib/session";
import { applyCopilotExtractionSchema, copilotIntakeSchema, type IntakeExtraction } from "@/lib/validation/copilot";

export interface CopilotSourceDto {
  id: string;
  sourceKind: KnowledgeSourceKind;
  title: string;
  snippet: string;
  priceMinor: number | null;
  currency: string | null;
}

export interface CopilotRunDto {
  /** Null for a simulated response: nothing was stored, nothing can be applied. */
  runId: string | null;
  /** A canned demo answer that has nothing to do with the pasted message. */
  simulated: boolean;
  status: CopilotRunStatus;
  failureCode: string | null;
  createdAt: string;
  redactionCount: number;
  extraction: IntakeExtraction | null;
  draftReply: string | null;
  strippedPrices: string[];
  bannedPhrases: string[];
  sources: CopilotSourceDto[];
}

const SNIPPET_CHARS = 240;

function toSourceDto(source: { id: string; sourceKind: KnowledgeSourceKind; title: string; content: string; priceMinor: number | null; currency: string | null }): CopilotSourceDto {
  // A chunk's content starts by repeating its title.
  const body = source.content.startsWith(source.title) ? source.content.slice(source.title.length) : source.content;
  const { id, sourceKind, title, priceMinor, currency } = source;
  return { id, sourceKind, title, snippet: body.trim().slice(0, SNIPPET_CHARS), priceMinor, currency };
}

function toRunDto(result: IntakeResult): CopilotRunDto {
  return {
    runId: result.runId,
    simulated: false,
    status: result.status,
    failureCode: result.failureCode,
    createdAt: new Date().toISOString(),
    redactionCount: result.redactionCount,
    extraction: result.extraction,
    draftReply: result.draftReply,
    strippedPrices: result.strippedPrices,
    bannedPhrases: result.bannedPhraseHits.map((hit) => hit.phrase),
    sources: result.citations.map(toSourceDto),
  };
}

function simulatedRunDto(text: string): CopilotRunDto {
  const { redactionCount, extraction, draftReply, sources } = getDemoFallback(text);
  return {
    runId: null,
    simulated: true,
    status: "COMPLETED",
    failureCode: null,
    createdAt: new Date().toISOString(),
    redactionCount,
    extraction,
    draftReply,
    strippedPrices: [],
    bannedPhrases: [],
    sources: sources.map(toSourceDto),
  };
}

/** Same source and fallback as proxy.ts's login limiter. */
async function requestIp(): Promise<string> {
  const forwardedFor = (await headers()).get("x-forwarded-for");
  return forwardedFor?.split(",")[0]?.trim() || "127.0.0.1";
}

/** Provider failures come back as a `status` for the panel to explain. The
 * demo clinic is answered with a canned run whenever a limit is reached; a
 * real clinic is told. */
export const runCopilotAction = createSafeAction(copilotIntakeSchema, requireSessionUser, async (input, user): Promise<CopilotRunDto> => {
  const isDemo = isDemoClinic(user.clinicId);

  const limit = await checkCopilotLimits(user.clinicId, await requestIp());
  if (limit !== "ALLOWED") {
    if (isDemo) return simulatedRunDto(input.text);
    throw new Error(limit === "LIMITED" ? "Your clinic has reached today's copilot limit. Please try again tomorrow." : "The copilot is temporarily unavailable. Please try again in a few minutes.");
  }

  const result = await runIntakeService(user.clinicId, user.id, input, { defer: after });
  if (isDemo && result.status === "RATE_LIMITED") return simulatedRunDto(input.text);
  return toRunDto(result);
});

export const applyCopilotExtractionAction = createSafeAction(applyCopilotExtractionSchema, requireSessionUser, async (input, user) => {
  const { leadId, appliedAt } = await applyExtractionService(user.clinicId, user.id, input);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  return { leadId, appliedAt: appliedAt.toISOString() };
});
