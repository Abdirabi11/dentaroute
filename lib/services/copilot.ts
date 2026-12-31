import { type CopilotRunStatus, Prisma } from "@prisma/client";
import { getLlmProvider } from "@/lib/ai";
import { type BannedPhraseHit, resolveCitations, validateGrounding } from "@/lib/ai/grounding";
import { buildDraftInstruction, buildExtractionInstruction, containsFence, DRAFT_SYSTEM_PROMPT, EXTRACTION_SYSTEM_PROMPT, PROMPT_VERSION } from "@/lib/ai/prompts/intake";
import { AiProviderError, type LlmProvider } from "@/lib/ai/provider";
import { type PiiKind, scrubPii } from "@/lib/ai/scrub-pii";
import { sanitizeText } from "@/lib/ai/text";
import { safeToken, startCopilotTrace, traceNow } from "@/lib/ai/trace";
import { prisma } from "@/lib/db";
import { isDemoClinic } from "@/lib/demo";
import { COPILOT_NOTE_PREFIX, COPILOT_ORIGIN } from "@/lib/services/copilot-note";
import { type RetrievedChunk, retrieveForClinic, RRF_K } from "@/lib/services/copilot-retrieval";
import { mirrorLeadToPatient } from "@/lib/services/leads";
import { type ApplyCopilotExtractionInput, copilotInputCap, type CopilotIntakeInput, type IntakeExtraction, intakeExtractionSchema } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * AI Intake Copilot: one pasted patient message in, one reviewed-by-a-human
 * draft out. scrub -> retrieve -> extract -> draft -> validate -> persist.
 *
 * Only scrubbed text leaves the app. Nothing here contacts a patient, and a
 * lead changes only through `applyExtraction`, on a click. Every run that reaches a provider leaves a CopilotRun row,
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

/** How many fields the model filled in; a count is all a trace may carry. */
function countPopulated({ patient, requestedTreatments, hasXray, urgencyStated }: IntakeExtraction): number {
  return [patient.name, patient.country, patient.contactLanguage, requestedTreatments[0] ?? null, hasXray, urgencyStated].filter((value) => value !== null).length;
}

export interface RunIntakeOptions {
  /** Replaces the configured model, for tests and evals. */
  llm?: LlmProvider;
  /** Runs the trace upload after the response, e.g. Next's `after`. Without
   * it the upload is awaited, so that a script doesn't exit first. */
  defer?: (task: () => Promise<void>) => void;
}

const addTokens = (total: number | null, more: number | undefined) => (more === undefined ? total : (total ?? 0) + more);

/**
 * Provider failures come back as a `status`. It throws only for a bad
 * request (message too long, another clinic's lead), a provider this clinic
 * may not use, or a database failure.
 */
export async function runIntake(clinicId: string, actorId: string, input: CopilotIntakeInput, opts: RunIntakeOptions = {}): Promise<IntakeResult> {
  const startedAt = traceNow();
  const normalized = sanitizeText(input.text).trim();
  if (!normalized) throw new Error("Paste the patient's message first");
  const maxChars = copilotInputCap(clinicId);
  if (normalized.length > maxChars) throw new Error(`This message is too long (${normalized.length} of ${maxChars} characters)`);
  if (input.leadId) {
    const lead = await prisma.lead.findFirst({ where: { id: input.leadId, clinicId }, select: { id: true } });
    if (!lead) throw new Error("Lead not found");
  }
  // First, so that a refused provider throws before anything is stored.
  const llm = opts.llm ?? getLlmProvider(clinicId);

  const scrubStartedAt = traceNow();
  const scrubbed = scrubPii(normalized);
  const trace = startCopilotTrace(startedAt, {
    clinicId: safeToken(clinicId),
    promptVersion: safeToken(PROMPT_VERSION),
    providerName: safeToken(llm.name),
    modelName: safeToken(llm.model),
    inputChars: normalized.length,
    redactionCount: scrubbed.redactionCount,
    isDemo: isDemoClinic(clinicId),
  });
  trace.span("scrub", scrubStartedAt, { charCount: normalized.length, redactionCount: scrubbed.redactionCount, patternsHit: scrubbed.patternsHit });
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
      langfuseTraceId: trace.id,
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
  /** The step in progress, for the trace. */
  let step: { name: "embed.query" | "retrieve.hybrid" | "extract" | "draft"; startedAt: number } = { name: "embed.query", startedAt: traceNow() };

  const sendTrace = async (status: CopilotRunStatus, failureCode: string | null) => {
    trace.end({ runId: safeToken(run.id), status, failureCode: failureCode ? safeToken(failureCode) : null, locale: result.extraction?.detectedLanguage ?? null });
    if (opts.defer) opts.defer(() => trace.flush());
    else await trace.flush();
  };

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
        latencyMs: Math.round(traceNow() - startedAt),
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
    await sendTrace(status, failureCode);
    return result;
  };

  try {
    // Without the placeholders, or "[PHONE]" would match an FAQ about phones.
    const query = scrubbed.text.replace(/\[(?:URL|EMAIL|ACCOUNT|PHONE|ID_NUMBER|NUMBER)\]/g, " ");
    result.retrieved = await retryOnceIfRateLimited(() =>
      retrieveForClinic(clinicId, query, {
        onEmbedded: (dims) => {
          trace.span("embed.query", step.startedAt, { charCount: query.length, dims });
          step = { name: "retrieve.hybrid", startedAt: traceNow() };
        },
      }),
    );
    if (step.name === "retrieve.hybrid") {
      trace.span("retrieve.hybrid", step.startedAt, {
        k: RRF_K,
        fusedIds: result.retrieved.map((chunk) => safeToken(chunk.id)),
        rrfScores: result.retrieved.map((chunk) => chunk.rrf),
        vectorScores: result.retrieved.map((chunk) => chunk.vectorScore),
        ftsScores: result.retrieved.map((chunk) => chunk.ftsScore),
      });
    }

    stage = "extract";
    step = { name: "extract", startedAt: traceNow() };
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
    trace.span(
      "extract",
      step.startedAt,
      { sourceCount: result.retrieved.length, schemaValid: true, repairAttempts: extracted.repairAttempts, detectedLanguage: extraction.detectedLanguage, fieldsPopulated: countPopulated(extraction) },
      { model: safeToken(extracted.modelName), inputTokens: extracted.inputTokens, outputTokens: extracted.outputTokens },
    );

    // The extraction is kept for the coordinator, but a message that tries to
    // steer the model doesn't get to steer a reply.
    if (extraction.injectionSuspected) return await finish("REFUSED", "INJECTION_SUSPECTED");
    if (input.extractOnly) return await finish("COMPLETED", null);
    if (result.retrieved.length === 0) return await finish("RETRIEVAL_EMPTY", "NO_SOURCES");

    stage = "draft";
    step = { name: "draft", startedAt: traceNow() };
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
    trace.span(
      "draft",
      step.startedAt,
      { sourceCount: result.retrieved.length, citationCount: cited.length },
      { model: safeToken(drafted.modelName), inputTokens: drafted.inputTokens, outputTokens: drafted.outputTokens },
    );
    const validateStartedAt = traceNow();
    const grounded = validateGrounding(draft, cited);
    result.citations = cited;
    result.draftReply = grounded.draft || null;
    result.strippedPrices = grounded.strippedPrices;
    result.bannedPhraseHits = grounded.bannedPhraseHits;

    trace.span("validate.citations", validateStartedAt, {
      valid: grounded.strippedPrices.length === 0,
      citedIds: cited.map((chunk) => safeToken(chunk.id)),
      strippedPriceCount: grounded.strippedPrices.length,
      bannedPhraseCount: grounded.bannedPhraseHits.length,
    });

    const flags: ReviewFlag[] = [];
    if (grounded.strippedPrices.length > 0) flags.push("PRICE_STRIPPED");
    if (grounded.bannedPhraseHits.length > 0) flags.push("BANNED_PHRASE");
    return await finish("COMPLETED", flags.join("+") || null);
  } catch (err) {
    if (err instanceof AiProviderError) {
      trace.failedSpan(step.name, step.startedAt, err.code);
      return finish(statusForError(err, stage), err.code);
    }
    // Not a provider failure, so not ours to explain. Don't leave the run
    // PENDING, but let the original error through even if that fails too.
    await prisma.copilotRun.updateMany({ where: { id: run.id, clinicId, status: "PENDING" }, data: { status: "PROVIDER_ERROR", failureCode: "INTERNAL_ERROR" } }).catch(() => undefined);
    await sendTrace("PROVIDER_ERROR", "INTERNAL_ERROR");
    throw err;
  }
}

/**
 * "Apply to Lead": writes the fields the coordinator ticked, and one Activity
 * that names them, the coordinator (`userId`) and the copilot as origin. Only
 * once per run, so a double click can't log it twice.
 *
 * Everything the browser sends back is checked again here. A service may only
 * be linked if this run matched it, and if this clinic still has both the
 * service and the chunk it was matched through.
 */
export async function applyExtraction(clinicId: string, actorId: string, input: ApplyCopilotExtractionInput): Promise<{ leadId: string; appliedAt: Date }> {
  const { runId, leadId, serviceIds = [], ...values } = input;
  const fields = [...Object.keys(values).filter((name) => values[name as keyof typeof values] !== undefined), ...(serviceIds.length > 0 ? ["services"] : [])];
  if (fields.length === 0) throw new Error("Select at least one field to apply");

  return prisma.$transaction(async (tx) => {
    const run = await tx.copilotRun.findFirst({ where: { id: runId, clinicId, leadId }, select: { extraction: true, citations: { select: { chunkId: true } } } });
    const lead = await tx.lead.findFirst({ where: { id: leadId, clinicId }, select: { id: true } });
    if (!run || !lead) throw new Error("Copilot run not found");
    const extraction = intakeExtractionSchema.safeParse(run.extraction);
    if (!extraction.success) throw new Error("This run has nothing to apply");

    const matched = new Set(extraction.data.requestedTreatments.map((treatment) => treatment.matchedServiceId));
    const [chunks, services] = await Promise.all([
      tx.knowledgeChunk.findMany({
        where: { clinicId, OR: [{ id: { in: run.citations.map((citation) => citation.chunkId) } }, { sourceKind: "SERVICE", sourceId: { in: serviceIds } }] },
        select: { id: true, sourceKind: true, sourceId: true },
      }),
      tx.service.findMany({ where: { id: { in: serviceIds }, clinicId, isActive: true }, select: { id: true } }),
    ]);
    const available = new Set(services.map((service) => service.id));
    const indexed = new Set(chunks.filter((chunk) => chunk.sourceKind === "SERVICE").map((chunk) => chunk.sourceId));
    if (!serviceIds.every((id) => matched.has(id) && available.has(id) && indexed.has(id))) throw new Error("One or more services are no longer available");

    // Claims the run atomically: of two concurrent clicks, one gets count 0.
    const appliedAt = new Date();
    const { count } = await tx.copilotRun.updateMany({ where: { id: runId, clinicId, appliedAt: null }, data: { appliedAt, appliedById: actorId } });
    if (count === 0) throw new Error("These details were already applied");

    const { urgency, ...columns } = values;
    // Prisma skips undefined, so unticked fields keep their value. Urgency is
    // stored as the ad lead forms send it: "as_soon_as_possible".
    const updated = await tx.lead.update({
      where: { id: leadId },
      data: { ...columns, urgency: urgency === "ASAP" ? "as_soon_as_possible" : urgency?.toLowerCase() },
    });
    await tx.leadService.createMany({ data: serviceIds.map((serviceId) => ({ leadId, serviceId })), skipDuplicates: true });
    await mirrorLeadToPatient(tx, updated);

    const cited = new Set(run.citations.map((citation) => citation.chunkId));
    await tx.activity.create({
      data: {
        clinicId,
        leadId,
        userId: actorId,
        type: "NOTE",
        body: `${COPILOT_NOTE_PREFIX}applied ${fields.join(", ")}`,
        meta: { origin: COPILOT_ORIGIN, runId, fields, citedChunkIds: chunks.filter((chunk) => cited.has(chunk.id)).map((chunk) => chunk.id) },
      },
    });
    return { leadId, appliedAt };
  });
}
