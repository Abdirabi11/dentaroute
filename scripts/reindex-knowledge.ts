import "dotenv/config";
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { buildChunksForClinic, embedPending, getIndexStats, markAllPending, upsertChunks } from "@/lib/services/knowledge-chunks";

/**
 * Rebuilds one clinic's copilot knowledge index from its services, prices,
 * FAQs and hotels. Only new or changed chunks are embedded; `--full`
 * re-embeds all of them.
 *
 *   npx tsx scripts/reindex-knowledge.ts --clinic <id> [--full]
 */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { clinic: { type: "string" }, full: { type: "boolean", default: false } } });
  const clinicId = values.clinic;
  if (!clinicId) throw new Error("Usage: npx tsx scripts/reindex-knowledge.ts --clinic <id> [--full]");

  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true } });
  if (!clinic) throw new Error(`No clinic with id "${clinicId}"`);
  console.log(`Reindexing ${clinic.name} (${clinicId})${values.full ? ", full" : ""}`);

  const startedAt = performance.now();
  const chunks = await buildChunksForClinic(clinicId);
  const result = await upsertChunks(clinicId, chunks, { pruneMissing: true });
  if (values.full) await markAllPending(clinicId);
  const chunkedAt = performance.now();
  const { embedded, model } = await embedPending(clinicId);
  const embeddedAt = performance.now();

  const stats = await getIndexStats(clinicId);
  console.log(`Chunks: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged, ${result.removed} removed`);
  console.log(`Embedded ${embedded} with ${model}`);
  for (const row of stats.bySourceKind) console.log(`  ${row.sourceKind.padEnd(12)} ${row.total} (${row.embedded} embedded)`);
  console.log(`  ${"TOTAL".padEnd(12)} ${stats.total} (${stats.embedded} embedded, ${stats.pending} pending)`);
  console.log(`Chunking ${Math.round(chunkedAt - startedAt)} ms, embedding ${Math.round(embeddedAt - chunkedAt)} ms`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err: unknown) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
