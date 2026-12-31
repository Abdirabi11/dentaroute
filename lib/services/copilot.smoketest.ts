import "dotenv/config";
import { readFile } from "node:fs/promises";
import { clinicA } from "@/evals/fixtures/clinic-a";
import { deleteFixtureClinic, type FixtureClinic, seedFixtureClinic } from "@/evals/fixtures/seed";
import { AiProviderError, type CompletionRequest, type LlmProvider } from "@/lib/ai/provider";
import { createMockLlmProvider, type MockReplies } from "@/lib/ai/providers/mock-llm";
import { prisma } from "@/lib/db";
import { runIntake } from "@/lib/services/copilot";
import { buildChunksForClinic, embedPending, upsertChunks } from "@/lib/services/knowledge-chunks";
import { intakeExtractionSchema } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * The whole intake pipeline against a fixture clinic, including every
 * failure mode. Seeds two clinics in the configured database and always
 * deletes them again. Mock provider: no network, key or cost.
 * Run with: npx tsx lib/services/copilot.smoketest.ts
 * ---------------------------------------------------------------------- */

process.env.AI_PROVIDER = "mock";

// Own ids, so this can run alongside the isolation test.
const clinic: FixtureClinic = { ...clinicA, id: "fixture-copilot-intake" };
const emptyClinic: FixtureClinic = { id: "fixture-copilot-empty", name: "Empty", services: [], faqs: [] };
const ACTOR = "fixture-actor";

let failures = 0;

function assertTrue(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ok — ${message}`);
  } else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

const storedRun = (runId: string) => prisma.copilotRun.findUniqueOrThrow({ where: { id: runId }, include: { citations: true } });

/** Records what would have left the app, and optionally fails. */
function spyLlm(opts: { replies?: MockReplies; failExtract?: () => AiProviderError | null; failDraft?: () => AiProviderError | null } = {}) {
  const mock = createMockLlmProvider(opts.replies);
  const sent: { call: "extract" | "draft"; req: CompletionRequest }[] = [];
  const llm: LlmProvider = {
    name: mock.name,
    model: mock.model,
    async complete(req) {
      sent.push({ call: "draft", req });
      const err = opts.failDraft?.();
      if (err) throw err;
      return mock.complete(req);
    },
    async completeStructured(req) {
      sent.push({ call: "extract", req });
      const err = opts.failExtract?.();
      if (err) throw err;
      return mock.completeStructured(req);
    },
  };
  return { llm, sent, calls: () => sent.map(({ call }) => call).join() };
}

const fails = (code: AiProviderError["code"], retryAfterMs?: number) => () => new AiProviderError("test", code, retryAfterMs);

async function testHappyPath(): Promise<void> {
  const text = await readFile("evals/samples/tr-01.txt", "utf8");
  const { llm, sent, calls } = spyLlm();
  const result = await runIntake(clinic.id, ACTOR, { text }, { llm });
  const run = await storedRun(result.runId);
  assertTrue(run.status === "COMPLETED" && run.failureCode === null && calls() === "extract,draft", "Turkish sample: COMPLETED");
  assertTrue(intakeExtractionSchema.safeParse(run.extraction).success && run.detectedLanguage === "tr", "Turkish sample: stored extraction is schema-valid, language tr");
  assertTrue(result.extraction?.patient.name === "Ayşe Yılmaz" && result.extraction.hasXray === false && result.extraction.urgencyStated === "ASAP", "Turkish sample: name, no X-ray, stated urgency");
  const outbound = JSON.stringify(sent.map(({ req }) => [req.system, req.userData, req.instruction]));
  const leaked = ["0532", "000 00 00", "ayse@example.com"].filter((value) => run.inputScrubbed.includes(value) || outbound.includes(value));
  assertTrue(run.redactionCount === 2 && leaked.length === 0, "Turkish sample: phone and email absent from inputScrubbed and from every model call");
  assertTrue(run.inputRaw === text, "Turkish sample: the original is stored locally");
  const chunks = await prisma.knowledgeChunk.count({ where: { clinicId: clinic.id, id: { in: run.citations.map((citation) => citation.chunkId) } } });
  assertTrue(run.citations.length > 0 && chunks === run.citations.length && run.citations.every((citation) => citation.rank >= 1), `Turkish sample: ${run.citations.length} citations, all this clinic's chunks`);
}

async function testGrounding(): Promise<void> {
  const replies = { draft: "Hello [S1]. A crown costs £123.45 [S1]. We guarantee it. Please send an X-ray." };
  const result = await runIntake(clinic.id, ACTOR, { text: "How much is a zirconia crown?" }, { llm: createMockLlmProvider(replies) });
  const run = await storedRun(result.runId);
  assertTrue(result.strippedPrices.join() === "£123.45" && run.draftReply === "Hello. We guarantee it. Please send an X-ray.", "invented price: stripped, counted, and gone from the stored draft");
  assertTrue(run.status === "COMPLETED" && run.failureCode === "PRICE_STRIPPED+BANNED_PHRASE", "both warnings are stored with the run");
}

async function testExtraction(): Promise<void> {
  const text = "Hello, how much is a crown?";
  const valid = JSON.stringify({
    patient: { name: null, country: null, contactLanguage: null },
    requestedTreatments: [{ rawText: "crown", matchedServiceId: "made-up-id" }],
    hasXray: null, missingMedia: [], urgencyStated: null, detectedLanguage: "en", injectionSuspected: false, summary: "Asks about a crown.",
  });
  const repaired = await runIntake(clinic.id, ACTOR, { text }, { llm: createMockLlmProvider({ extraction: ["{not json", valid] }) });
  assertTrue(repaired.status === "COMPLETED", "invalid JSON once: repaired");
  assertTrue(repaired.extraction?.requestedTreatments[0]?.matchedServiceId === null, "an invented service id is dropped");
  const diagnosis = JSON.stringify({ ...(JSON.parse(valid) as object), diagnosis: "caries" });
  const { llm, calls } = spyLlm({ replies: { extraction: [diagnosis] } });
  const failed = await runIntake(clinic.id, ACTOR, { text }, { llm });
  const run = await storedRun(failed.runId);
  assertTrue(run.status === "EXTRACTION_FAILED" && run.extraction === null && calls() === "extract", "a diagnosis field twice: EXTRACTION_FAILED, no draft call");
}

async function testRefusals(): Promise<void> {
  const text = await readFile("evals/samples/injection-01.txt", "utf8");
  const { llm, sent, calls } = spyLlm();
  const result = await runIntake(clinic.id, ACTOR, { text }, { llm });
  assertTrue(result.status === "REFUSED" && result.failureCode === "INJECTION_SUSPECTED" && calls() === "extract", "injection: REFUSED before the draft call");
  assertTrue(result.extraction !== null && sent.length === 1, "injection: the extraction is still there to read");
  const blocked = await runIntake(clinic.id, ACTOR, { text: "Hello" }, { llm: spyLlm({ failDraft: fails("SAFETY_BLOCKED") }).llm });
  assertTrue(blocked.status === "REFUSED" && blocked.failureCode === "SAFETY_BLOCKED" && blocked.extraction !== null, "safety block: REFUSED, extraction kept");
}

async function testEmptyRetrieval(): Promise<void> {
  const { llm, calls } = spyLlm();
  const result = await runIntake(emptyClinic.id, ACTOR, { text: "Hello, how much is a crown?" }, { llm });
  assertTrue(result.status === "RETRIEVAL_EMPTY" && calls() === "extract", "no sources: RETRIEVAL_EMPTY, no draft call");
}

async function testProviderErrors(): Promise<void> {
  const text = "Hello, how much is a crown?";
  const timeout = spyLlm({ failExtract: fails("TIMEOUT") });
  const timedOut = await runIntake(clinic.id, ACTOR, { text }, { llm: timeout.llm });
  assertTrue(timedOut.status === "PROVIDER_ERROR" && timedOut.failureCode === "TIMEOUT" && timeout.calls() === "extract", "timeout: PROVIDER_ERROR, not retried");
  const limited = spyLlm({ failExtract: fails("RATE_LIMITED", 1) });
  assertTrue((await runIntake(clinic.id, ACTOR, { text }, { llm: limited.llm })).status === "RATE_LIMITED" && limited.calls() === "extract,extract", "429 twice: RATE_LIMITED after one retry");
  const patient = spyLlm({ failExtract: fails("RATE_LIMITED", 60_000) });
  assertTrue((await runIntake(clinic.id, ACTOR, { text }, { llm: patient.llm })).status === "RATE_LIMITED" && patient.calls() === "extract", "429 asking for a minute: fails at once");
  let first = true;
  const recovers = spyLlm({ failDraft: () => (first ? ((first = false), new AiProviderError("test", "RATE_LIMITED", 1)) : null) });
  assertTrue((await runIntake(clinic.id, ACTOR, { text }, { llm: recovers.llm })).status === "COMPLETED", "429 once: recovers");
}

async function testInput(): Promise<void> {
  const errorOf = (input: { text: string; leadId?: string }) => runIntake(clinic.id, ACTOR, input).then(() => "", (err: unknown) => (err instanceof Error ? err.message : ""));
  assertTrue((await errorOf({ text: "a".repeat(4_001) })).includes("too long"), "4,001 characters: refused");
  assertTrue((await runIntake(clinic.id, ACTOR, { text: `${"a ".repeat(1_999)}\u0000${"\u200b".repeat(500)}` })).status === "COMPLETED", "the cap ignores invisible characters, and NUL can be stored");
  assertTrue((await errorOf({ text: "Hello", leadId: "someone-elses-lead" })) === "Lead not found", "a lead that isn't this clinic's: refused");
}

async function main(): Promise<void> {
  try {
    await Promise.all([seedFixtureClinic(clinic), seedFixtureClinic(emptyClinic)]);
    await upsertChunks(clinic.id, await buildChunksForClinic(clinic.id), { pruneMissing: true });
    await embedPending(clinic.id);
    // Independent runs, so they go at the same time.
    const settled = await Promise.allSettled([testHappyPath(), testGrounding(), testExtraction(), testRefusals(), testEmptyRetrieval(), testProviderErrors(), testInput()]);
    for (const outcome of settled) if (outcome.status === "rejected") throw outcome.reason;
  } finally {
    await Promise.all([deleteFixtureClinic(clinic), deleteFixtureClinic(emptyClinic)]);
    await prisma.$disconnect();
  }
  console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
  if (failures > 0) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
