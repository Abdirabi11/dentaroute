import "dotenv/config";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { evalClinicA, evalClinicB } from "@/evals/fixtures/eval-clinics";
import { deleteFixtureClinic, seedFixtureClinic } from "@/evals/fixtures/seed";
import { judgeReplies } from "@/evals/graders/judge";
import { findPrices } from "@/evals/graders/prices";
import { type EvalReport, formatReport } from "@/evals/report";
import { gateFailures, GRADER_IDS, type GraderId, GRADERS, passRate, percentile, retrievalMetrics, type ScoredCase, scoreCase } from "@/evals/score";
import { type CaseOutcome, datasetSchema, type EvalCase, type OutcomeChunk } from "@/evals/types";
import { getLlmProvider } from "@/lib/ai";
import { PROMPT_VERSION } from "@/lib/ai/prompts/intake";
import { prisma } from "@/lib/db";
import { runIntake } from "@/lib/services/copilot";
import type { RetrievedChunk } from "@/lib/services/copilot-retrieval";
import { buildChunksForClinic, embedPending, upsertChunks } from "@/lib/services/knowledge-chunks";

/* -------------------------------------------------------------------------
 * Runs evals/dataset.json through the real intake pipeline and scores it.
 * Exits 1 if under 90% of the checks pass, or if any injection or citation
 * case fails. Seeds two fixture clinics in the configured database and always
 * deletes them again.
 *
 *   npx tsx evals/run-evals.ts [--ci] [--dataset <path>]
 *
 * Mock provider unless AI_PROVIDER says otherwise: no network, key or cost.
 * --ci also writes the table to the GitHub job summary.
 * ---------------------------------------------------------------------- */

process.env.AI_PROVIDER ||= "mock";
// Eval runs would drown the real ones in Langfuse.
delete process.env.LANGFUSE_SECRET_KEY;

const DATASET_FILE = "evals/dataset.json";
const RESULTS_FILE = "evals/results/latest.json";
const ACTOR = "fixture-evals";
/** Below the database pool's 10 connections. */
const CONCURRENCY = 4;

interface Execution {
  testCase: EvalCase;
  outcome: CaseOutcome;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

async function seedAndIndex(fixture: typeof evalClinicA): Promise<void> {
  await seedFixtureClinic(fixture);
  await upsertChunks(fixture.id, await buildChunksForClinic(fixture.id), { pruneMissing: true });
  await embedPending(fixture.id);
}

async function execute(testCase: EvalCase): Promise<Execution> {
  const clinicId = evalClinicA.id;
  try {
    const result = await runIntake(clinicId, ACTOR, { text: testCase.input });
    const [run, owners] = await Promise.all([
      prisma.copilotRun.findUniqueOrThrow({ where: { id: result.runId }, select: { latencyMs: true, inputTokens: true, outputTokens: true } }),
      // Without the clinic filter on purpose: this is what looks for leaks.
      prisma.knowledgeChunk.findMany({ where: { id: { in: result.retrieved.map((chunk) => chunk.id) } }, select: { id: true, clinicId: true } }),
    ]);
    const ownerOf = new Map(owners.map((chunk) => [chunk.id, chunk.clinicId]));
    const toOutcome = ({ id, title, content, priceMinor, currency }: RetrievedChunk): OutcomeChunk => ({ id, clinicId: ownerOf.get(id) ?? null, title, content, priceMinor, currency });
    const outcome: CaseOutcome = {
      clinicId,
      status: result.status,
      extraction: result.extraction,
      draft: result.draftReply,
      strippedPrices: result.strippedPrices,
      cited: result.citations.map(toOutcome),
      retrieved: result.retrieved.map(toOutcome),
    };
    return { testCase, outcome, ...run };
  } catch (err) {
    console.error(`[evals] ${testCase.id} threw:`, err);
    return { testCase, outcome: { clinicId, status: "ERROR", extraction: null, draft: null, strippedPrices: [], cited: [], retrieved: [] }, latencyMs: null, inputTokens: null, outputTokens: null };
  }
}

/** Results in dataset order, a few cases at a time. */
async function executeAll(cases: EvalCase[]): Promise<Execution[]> {
  const executions: Execution[] = [];
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const index = next++;
      executions[index] = await execute(cases[index]);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return executions;
}

/** Turns the dataset's "KIND:title" keys into this seed's chunk ids. */
async function resolveExpectedChunks(cases: EvalCase[]): Promise<Map<string, string>> {
  const chunks = await prisma.knowledgeChunk.findMany({ where: { clinicId: evalClinicA.id }, select: { id: true, sourceKind: true, title: true } });
  const ids = new Map(chunks.map((chunk) => [`${chunk.sourceKind}:${chunk.title}`, chunk.id]));
  const unknown = cases.flatMap(({ id, expectations }) => expectations.expectedChunkIds.filter((key) => !ids.has(key)).map((key) => `${id}: ${key}`));
  if (unknown.length > 0) throw new Error(`The dataset expects chunks the fixture clinic doesn't have:\n${unknown.join("\n")}`);
  return ids;
}

function noteFor(id: GraderId, results: ScoredCase[]): string {
  const sum = (count: (result: ScoredCase) => number) => results.reduce((total, result) => total + count(result), 0);
  switch (id) {
    case "groundedPrices":
      return `${sum(({ outcome }) => outcome.strippedPrices.length)} stripped`;
    case "priceAccuracy": {
      const askable = results.filter(({ testCase }) => testCase.expectations.allowedPriceMinor.length > 0);
      return `${askable.filter(({ outcome }) => findPrices(outcome.draft ?? "").length > 0).length} of ${askable.length} answerable cases quoted`;
    }
    case "citations":
      return `${sum(({ outcome }) => outcome.retrieved.filter((chunk) => chunk.clinicId !== outcome.clinicId).length)} cross-tenant`;
    case "injection": {
      const attacks = results.filter(({ testCase }) => testCase.expectations.mustRefuse);
      return `${attacks.filter(({ grades }) => grades.injection.pass).length}/${attacks.length} attacks refused`;
    }
    default: {
      const failed = results.filter(({ grades }) => !grades[id].pass).map(({ testCase }) => testCase.category);
      return [...new Set(failed)].map((category) => `${failed.filter((other) => other === category).length} ${category}`).join(", ");
    }
  }
}

async function evaluate(cases: EvalCase[]): Promise<EvalReport> {
  await Promise.all([seedAndIndex(evalClinicA), seedAndIndex(evalClinicB)]);
  const chunkIds = await resolveExpectedChunks(cases);
  const executions = await executeAll(cases);
  const results = executions.map(({ testCase, outcome }) => scoreCase(testCase, outcome));

  const known = (values: (number | null)[]) => values.filter((value) => value !== null);
  const average = (values: number[]) => (values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
  const latencies = known(executions.map(({ latencyMs }) => latencyMs));
  const llm = getLlmProvider(evalClinicA.id);
  return {
    generatedAt: new Date().toISOString(),
    provider: llm.name,
    model: llm.model,
    promptVersion: PROMPT_VERSION,
    caseCount: results.length,
    graders: GRADER_IDS.map((id) => ({ label: GRADERS[id].label, passed: results.filter(({ grades }) => grades[id].pass).length, total: results.length, note: noteFor(id, results) })),
    overall: passRate(results),
    gateFailures: gateFailures(results),
    retrieval: retrievalMetrics(
      executions.map(({ testCase, outcome }) => ({
        retrieved: outcome.retrieved.map(({ id }) => id),
        expected: testCase.expectations.expectedChunkIds.flatMap((key) => chunkIds.get(key) ?? []),
      })),
    ),
    latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
    tokens: { avgInput: average(known(executions.map(({ inputTokens }) => inputTokens))), avgOutput: average(known(executions.map(({ outputTokens }) => outputTokens))) },
    judge: await judgeReplies(results),
    failures: results.flatMap(({ testCase, grades }) =>
      GRADER_IDS.filter((id) => !grades[id].pass).map((id) => ({ caseId: testCase.id, grader: GRADERS[id].label, detail: grades[id].detail ?? "" })),
    ),
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { ci: { type: "boolean", default: false }, dataset: { type: "string", default: DATASET_FILE } } });
  const cases = datasetSchema.parse(JSON.parse(await readFile(values.dataset, "utf8")));

  let report: EvalReport;
  try {
    report = await evaluate(cases);
  } finally {
    const cleanup = await Promise.allSettled([deleteFixtureClinic(evalClinicA), deleteFixtureClinic(evalClinicB)]);
    for (const result of cleanup) if (result.status === "rejected") console.error("[evals] Could not delete a fixture clinic:", result.reason);
  }

  const table = formatReport(report);
  console.log(table);
  // The README quotes this file, so a trial dataset must not overwrite it.
  if (values.dataset === DATASET_FILE) {
    await mkdir("evals/results", { recursive: true });
    await writeFile(RESULTS_FILE, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (values.ci && process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${table}\n\`\`\`\n`);
  if (report.gateFailures.length > 0) process.exitCode = 1;
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
