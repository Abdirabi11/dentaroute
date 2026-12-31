import "dotenv/config";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { runIntake } from "@/lib/services/copilot";
import { SYSTEM_ACTOR_ID } from "@/lib/services/sla";
import { copilotIntakeSchema } from "@/lib/validation/copilot";

/**
 * Runs one patient message through the copilot and prints the result. Stores
 * a CopilotRun like any other run. Index the clinic first
 * (scripts/reindex-knowledge.ts), with the same AI_PROVIDER.
 *
 *   npx tsx scripts/try-copilot.ts --clinic demo-clinic --file evals/samples/tr-01.txt
 */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { clinic: { type: "string" }, file: { type: "string" } } });
  if (!values.clinic || !values.file) throw new Error("Usage: npx tsx scripts/try-copilot.ts --clinic <id> --file <path>");
  const input = copilotIntakeSchema.parse({ text: await readFile(values.file, "utf8") });

  const result = await runIntake(values.clinic, SYSTEM_ACTOR_ID, input);
  const run = await prisma.copilotRun.findFirstOrThrow({ where: { id: result.runId, clinicId: values.clinic } });

  console.log(`Run ${run.id}: ${run.status}${run.failureCode ? ` (${run.failureCode})` : ""}`);
  console.log(`${run.providerName} / ${run.modelName}, ${run.promptVersion}, ${run.latencyMs} ms, tokens ${run.inputTokens ?? "?"} in / ${run.outputTokens ?? "?"} out`);
  console.log(`\nScrubbed input (${run.redactionCount} redacted: ${result.patternsHit.join(", ") || "none"})\n${run.inputScrubbed.trim()}`);
  console.log(`\nExtraction\n${JSON.stringify(run.extraction, null, 2)}`);
  console.log(`\nSources`);
  for (const [i, chunk] of result.retrieved.entries()) {
    console.log(`  ${result.citations.includes(chunk) ? "*" : " "} S${i + 1} ${chunk.sourceKind.padEnd(12)} ${chunk.title}  rrf ${chunk.rrf.toFixed(4)}`);
  }
  console.log(`\nDraft\n${run.draftReply ?? "(none)"}`);
  console.log(`\nStripped prices: ${result.strippedPrices.join(", ") || "none"}`);
  console.log(`Banned phrases: ${result.bannedPhraseHits.map((hit) => `${hit.locale}: ${hit.phrase}`).join(", ") || "none"}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err: unknown) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
