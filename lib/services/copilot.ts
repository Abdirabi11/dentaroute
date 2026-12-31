import { type CopilotRunStatus, Prisma } from "@prisma/client";
import { getLlmProvider } from "@/lib/ai";
import { type BannedPhraseHit, resolveCitations, validateGrounding } from "@/lib/ai/grounding";
import { buildDraftInstruction, buildExtractionInstruction, containsFence, DRAFT_SYSTEM_PROMPT, EXTRACTION_SYSTEM_PROMPT, PROMPT_VERSION } from "@/lib/ai/prompts/intake";
import { AiProviderError, type LlmProvider } from "@/lib/ai/provider";
import { type PiiKind, scrubPii } from "@/lib/ai/scrub-pii";
import { sanitizeText } from "@/lib/ai/text";
import { prisma } from "@/lib/db";
import { type RetrievedChunk, retrieveForClinic } from "@/lib/services/copilot-retrieval";
import { COPILOT_MAX_INPUT_CHARS, type CopilotIntakeInput, type IntakeExtraction, intakeExtractionSchema } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * AI Intake Copilot: one pasted patient message in, one reviewed-by-a-human
 * draft out. scrub -> retrieve -> extract -> draft -> validate -> persist.
 *
 * Only scrubbed text leaves the app. Nothing here contacts a patient or
 * changes a lead. Every run that reaches a provider leaves a CopilotRun row,
 * whatever happens to it.
 * ---------------------------------------------------------------------- */

const EXTRACTION_TIMEOUT_MS = 12_000;
const DRAFT_TIMEOUT_MS = 20_000;
/** If the provider asks for a longer pause than this, fail now: someone is
 * waiting for the answer. */
const MAX_RETRY_WAIT_MS = 5_000;
const DEFAULT_RETRY_WAIT_MS = 1_000;

/** Why a COMPLETED run still needs a second look. Stored in `failureCode`,
 * joined with "+", so the warning outlives the response. */
type ReviewFlag = "PRICE_STRIPPED" | "BANNED_PHRASE";

export interface IntakeResult {
  runId: string;
  status: CopilotRunStatus;
  failureCode: string | null;
  redactionCount: number;
  patternsHit: PiiKind[];
  /** Null when extraction failed or was never reached. */
  extraction: IntakeExtraction | null;
  /** Already validated. Null unless COMPLETED, or if nothing survived. */
  draftReply: string | null;
  strippedPrices: string[];
  bannedPhraseHits: BannedPhraseHit[];
  /** The chunks the draft cites. */
  citations: RetrievedChunk[];
  /** Every chunk the model was shown, best first. */
  retrieved: RetrievedChunk[];
}

/** One more try after a 429, and only a 429: retrying timeouts is how a
 * small quota disappears. */
async function retryOnceIfRateLimited<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof AiProviderError) || err.code !== "RATE_LIMITED") throw err;
    const wait = err.retryAfterMs ?? DEFAULT_RETRY_WAIT_MS;
    if (wait > MAX_RETRY_WAIT_MS) throw err;
    await new Promise((resolve) => setTimeout(resolve, wait + Math.random() * 500));
    return run();
  }
}

function statusForError(err: AiProviderError, stage: "retrieve" | "extract" | "draft"): CopilotRunStatus {
  switch (err.code) {
    case "RATE_LIMITED":
      return "RATE_LIMITED";
    case "SAFETY_BLOCKED":
      return "REFUSED";
    case "INVALID_RESPONSE":
      return stage === "extract" ? "EXTRACTION_FAILED" : "PROVIDER_ERROR";
    case "TIMEOUT":
    case "UNAVAILABLE":
      return "PROVIDER_ERROR";
  }
}

/** Drops ids the model made up or took from a source that isn't a service. */
function keepRetrievedServiceIds(extraction: IntakeExtraction, retrieved: RetrievedChunk[]): IntakeExtraction {
  const serviceIds = new Set(retrieved.filter((chunk) => chunk.sourceKind === "SERVICE").map((chunk) => chunk.sourceId));
  return {
    ...extraction,
    requestedTreatments: extraction.requestedTreatments.map(({ rawText, matchedServiceId }) => ({
      rawText,
      matchedServiceId: matchedServiceId && serviceIds.has(matchedServiceId) ? matchedServiceId : null,
    })),
  };
}

const addTokens = (total: number | null, more: number | undefined) => (more === undefined ? total : (total ?? 0) + more);

/**
 * Provider failures come back as a `status`. It throws only for a bad
 * request (message too long, another clinic's lead), a provider this clinic
 * may not use, or a database failure.
 *
 * `opts.llm` replaces the configured model, for tests and evals.
 */
export async function runIntake(clinicId: string, actorId: string, input: CopilotIntakeInput, opts: { llm?: LlmProvider } = {}): Promise<IntakeResult> {
  const startedAt = performance.now();
  const normalized = sanitizeText(input.text).trim();
  if (!normalized) throw new Error("Paste the patient's message first");
  if (normalized.length > COPILOT_MAX_INPUT_CHARS) throw new Error(`This message is too long (${normalized.length} of ${COPILOT_MAX_INPUT_CHARS} characters)`);
  if (input.leadId) {
    const lead = await prisma.lead.findFirst({ where: { id: input.leadId, clinicId }, select: { id: true } });
    if (!lead) throw new Error("Lead not found");
  }
  // First, so that a refused provider throws before anything is stored.
  const llm = opts.llm ?? getLlmProvider(clinicId);

  const scrubbed = scrubPii(normalized);
  const run = await prisma.copilotRun.create({
    data: {
      clinicId,
      leadId: input.leadId,
      actorId,
      inputRaw: input.text.replaceAll("\u0000", ""), // Postgres can't store NUL.
      inputScrubbed: scrubbed.text,
      inputChars: normalized.length,
      redactionCount: scrubbed.redactionCount,
      promptVersion: PROMPT_VERSION,
      modelName: llm.model,
      providerName: llm.name,
    },
    select: { id: true },
  });

  const result: IntakeResult = {
    runId: run.id,
    status: "PENDING",
    failureCode: null,
    redactionCount: scrubbed.redactionCount,
    patternsHit: scrubbed.patternsHit,
    extraction: null,
    draftReply: null,
    strippedPrices: [],
    bannedPhraseHits: [],
    citations: [],
    retrieved: [],
  };
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let stage: "retrieve" | "extract" | "draft" = "retrieve";

  const finish = async (status: CopilotRunStatus, failureCode: string | null): Promise<IntakeResult> => {
    result.status = status;
    result.failureCode = failureCode;
    await prisma.copilotRun.update({
      where: { id: run.id, clinicId },
      data: {
        status,
        failureCode,
        detectedLanguage: result.extraction?.detectedLanguage,
        extraction: result.extraction ? (result.extraction satisfies Prisma.InputJsonObject) : undefined,
        draftReply: result.draftReply,
        inputTokens,
        outputTokens,
        latencyMs: Math.round(performance.now() - startedAt),
        citations: {
          create: result.citations.map((chunk) => ({
            chunkId: chunk.id,
            rank: result.retrieved.indexOf(chunk) + 1,
            vectorScore: chunk.vectorScore,
            ftsScore: chunk.ftsScore,
            rrfScore: chunk.rrf,
          })),
        },
      },
    });
    return result;
  };

  try {
    // Without the placeholders, or "[PHONE]" would match an FAQ about phones.
    const query = scrubbed.text.replace(/\[(?:URL|EMAIL|ACCOUNT|PHONE|ID_NUMBER|NUMBER)\]/g, " ");
    result.retrieved = await retryOnceIfRateLimited(() => retrieveForClinic(clinicId, query));

    stage = "extract";
    const extracted = await retryOnceIfRateLimited(() =>
      llm.completeStructured({
        system: EXTRACTION_SYSTEM_PROMPT,
        userData: scrubbed.text,
        instruction: buildExtractionInstruction(result.retrieved),
        schema: intakeExtractionSchema,
        signal: AbortSignal.timeout(EXTRACTION_TIMEOUT_MS),
        maxOutputTokens: 2_048,
        temperature: 0,
      }),
    );
    inputTokens = addTokens(inputTokens, extracted.inputTokens);
    outputTokens = addTokens(outputTokens, extracted.outputTokens);
    const extraction = keepRetrievedServiceIds(extracted.data, result.retrieved);
    extraction.injectionSuspected ||= containsFence(normalized);
    result.extraction = extraction;

    // The extraction is kept for the coordinator, but a message that tries to
    // steer the model doesn't get to steer a reply.
    if (extraction.injectionSuspected) return await finish("REFUSED", "INJECTION_SUSPECTED");
    if (result.retrieved.length === 0) return await finish("RETRIEVAL_EMPTY", "NO_SOURCES");

    stage = "draft";
    const drafted = await retryOnceIfRateLimited(() =>
      llm.complete({
        system: DRAFT_SYSTEM_PROMPT,
        userData: scrubbed.text,
        instruction: buildDraftInstruction(result.retrieved, extraction),
        signal: AbortSignal.timeout(DRAFT_TIMEOUT_MS),
        maxOutputTokens: 1_024,
        temperature: 0.3,
      }),
    );
    inputTokens = addTokens(inputTokens, drafted.inputTokens);
    outputTokens = addTokens(outputTokens, drafted.outputTokens);

    const { draft, cited } = resolveCitations(drafted.text, result.retrieved);
    const grounded = validateGrounding(draft, cited);
    result.citations = cited;
    result.draftReply = grounded.draft || null;
    result.strippedPrices = grounded.strippedPrices;
    result.bannedPhraseHits = grounded.bannedPhraseHits;

    const flags: ReviewFlag[] = [];
    if (grounded.strippedPrices.length > 0) flags.push("PRICE_STRIPPED");
    if (grounded.bannedPhraseHits.length > 0) flags.push("BANNED_PHRASE");
    return await finish("COMPLETED", flags.join("+") || null);
  } catch (err) {
    if (err instanceof AiProviderError) return finish(statusForError(err, stage), err.code);
    // Not a provider failure, so not ours to explain. Don't leave the run
    // PENDING, but let the original error through even if that fails too.
    await prisma.copilotRun.updateMany({ where: { id: run.id, clinicId, status: "PENDING" }, data: { status: "PROVIDER_ERROR", failureCode: "INTERNAL_ERROR" } }).catch(() => undefined);
    throw err;
  }
}
