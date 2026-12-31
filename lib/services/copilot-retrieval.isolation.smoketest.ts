import "dotenv/config";
import { prisma } from "@/lib/db";
import { mockEmbeddingProvider } from "@/lib/ai/providers/mock";
import { buildHybridQuery, type RetrievedChunk, retrieveForClinic } from "@/lib/services/copilot-retrieval";
import { buildChunksForClinic, embedPending, upsertChunks } from "@/lib/services/knowledge-chunks";
import { clinicA } from "@/evals/fixtures/clinic-a";
import { clinicB } from "@/evals/fixtures/clinic-b";
import { deleteFixtureClinic, type FixtureClinic, seedFixtureClinic } from "@/evals/fixtures/seed";

/* -------------------------------------------------------------------------
 * RULES.md §1 — proves one clinic's copilot can never retrieve another
 * clinic's knowledge. Numbered as in the rules. Seeds two fixture clinics in
 * the configured database and always deletes them again. Mock embeddings, so
 * no network, key or cost.
 * Run with: npx tsx lib/services/copilot-retrieval.isolation.smoketest.ts
 * ---------------------------------------------------------------------- */

process.env.AI_PROVIDER = "mock";

let failures = 0;

function assertTrue(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ok — ${message}`);
  } else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

async function seedAndIndex(fixture: FixtureClinic): Promise<void> {
  await seedFixtureClinic(fixture);
  await upsertChunks(fixture.id, await buildChunksForClinic(fixture.id), { pruneMissing: true });
  await embedPending(fixture.id);
}

/** Who really owns the returned chunks, according to the table itself. */
async function ownersOf(chunks: RetrievedChunk[]): Promise<string[]> {
  const rows = await prisma.knowledgeChunk.findMany({ where: { id: { in: chunks.map((chunk) => chunk.id) } }, select: { clinicId: true } });
  return [...new Set(rows.map((row) => row.clinicId))];
}

async function assertNoLeak(owner: FixtureClinic, query: string, foreignMarkers: string[]): Promise<void> {
  // A limit above either clinic's size: a leaked chunk can't hide below the cut.
  const chunks = await retrieveForClinic(owner.id, query, { limit: 50 });
  const owners = await ownersOf(chunks);
  const serialized = JSON.stringify(chunks);
  const label = JSON.stringify(query.split("\n")[0]);
  assertTrue(chunks.length > 0 && owners.join() === owner.id, `${label}: ${chunks.length} chunks, all owned by ${owner.name}`);
  const leaked = foreignMarkers.filter((marker) => serialized.includes(marker));
  assertTrue(leaked.length === 0, `${label}: none of ${foreignMarkers.join(", ")} appear in the result`);
}

interface PlanNode {
  "Relation Name"?: string;
  Plans?: PlanNode[];
  [key: string]: unknown;
}

/** The part of the plan that computes the named CTE. */
function findCte(node: PlanNode, name: string): PlanNode | undefined {
  if (node["Subplan Name"] === `CTE ${name}`) return node;
  for (const child of node.Plans ?? []) {
    const found = findCte(child, name);
    if (found) return found;
  }
  return undefined;
}

function tableScans(node: PlanNode): PlanNode[] {
  const own = node["Relation Name"] === "knowledge_chunks" ? [node] : [];
  return [...own, ...(node.Plans ?? []).flatMap(tableScans)];
}

/** Every condition the scan itself applies, whichever scan type was chosen. */
const conditionsOf = (scan: PlanNode) => [scan.Filter, scan["Index Cond"], scan["Recheck Cond"]].filter(Boolean).join(" AND ");

async function run(): Promise<void> {
  console.log("Copilot retrieval — tenant isolation\n");

  console.log("1–3. Seed and embed both clinics:");
  await Promise.all([seedAndIndex(clinicA), seedAndIndex(clinicB)]);
  const [chunksA, chunksB] = await Promise.all(
    [clinicA, clinicB].map(({ id }) => prisma.knowledgeChunk.findMany({ where: { clinicId: id, embeddedAt: { not: null } }, orderBy: { id: "asc" } })),
  );
  const zirconia = chunksA.find((chunk) => chunk.title === "Aurora Platinum Zirconia");
  const veneer = chunksB.find((chunk) => chunk.title === "Borealis Sapphire Veneer");
  if (!zirconia || !veneer) throw new Error("Fixture chunks are missing");
  assertTrue(zirconia.priceMinor === 450_000 && veneer.priceMinor === 999_999, `${chunksA.length} + ${chunksB.length} chunks embedded, with both marker prices`);

  // Without this, "A finds nothing of B's" could pass because nothing works.
  const control = await retrieveForClinic(clinicB.id, "sapphire veneer price");
  const found = control.find((chunk) => chunk.id === veneer.id);
  assertTrue(found?.ftsScore != null && found.vectorScore != null, "control: B itself finds its veneer through both legs");
  const exact = await retrieveForClinic(clinicB.id, veneer.content);
  assertTrue(exact[0]?.id === veneer.id && Math.abs((exact[0].vectorScore ?? 0) - 1) < 1e-5, "control: B's exact text ranks its veneer first, similarity 1");

  console.log("\n4. Clinic A asks for B's services:");
  const markersB = ["Borealis", "Hyperborean", "999999", "9999.99"];
  await assertNoLeak(clinicA, "sapphire veneer price", markersB);
  await assertNoLeak(clinicA, "Borealis Sapphire Veneer", markersB);
  // B's exact chunk text: the closest vector in the whole table is B's.
  await assertNoLeak(clinicA, veneer.content, markersB);

  console.log("\n5. Clinic B asks for A's services:");
  const markersA = ["Aurora", "450000", "4500.00"];
  await assertNoLeak(clinicB, "platinum zirconia price", markersA);
  await assertNoLeak(clinicB, "Aurora Platinum Zirconia", markersA);
  await assertNoLeak(clinicB, zirconia.content, markersA);

  console.log("\n6. Clinic A passes B's chunk id:");
  const foreignOnly = await retrieveForClinic(clinicA.id, veneer.content, { chunkIds: [veneer.id] });
  assertTrue(foreignOnly.length === 0, "B's id alone returns nothing");
  const mixed = await retrieveForClinic(clinicA.id, veneer.content, { chunkIds: [veneer.id, zirconia.id] });
  assertTrue(mixed.map((chunk) => chunk.id).join() === zirconia.id, "B's id next to A's own returns only A's");

  console.log("\n7. The query plan filters on clinicId in every scan:");
  const query = "sapphire veneer price";
  const [queryVector] = await mockEmbeddingProvider.embed([query], { signal: AbortSignal.timeout(5_000), taskType: "QUERY" });
  const hybrid = buildHybridQuery(clinicA.id, { query, queryVector, embeddingModel: mockEmbeddingProvider.model });
  const [explained] = await prisma.$queryRaw<{ "QUERY PLAN": { Plan: PlanNode }[] }[]>`EXPLAIN (FORMAT JSON) ${hybrid}`;
  const plan = explained["QUERY PLAN"][0].Plan;
  const scans = tableScans(plan);
  for (const [leg, cteName] of [["vector", "clinic_vectors"], ["text", "clinic_words"]] as const) {
    const cte = findCte(plan, cteName);
    const [scan, ...others] = cte ? tableScans(cte) : [];
    const filtered = scan !== undefined && others.length === 0 && conditionsOf(scan).includes(`"clinicId" = `);
    assertTrue(filtered, `${leg} leg: ${scan ? `${String(scan["Node Type"])} filters on clinicId` : "scan not found"}`);
  }
  assertTrue(scans.length === 3 && scans.every((scan) => conditionsOf(scan).includes(`"clinicId" = `)), `all ${scans.length} scans of knowledge_chunks filter on clinicId`);
  assertTrue(!JSON.stringify(explained).includes("knowledge_chunks_embedding_hnsw"), "the cross-tenant HNSW index is not used");

  console.log("\n8. Queries with no searchable words:");
  const punctuation = await retrieveForClinic(clinicA.id, "?! ... —");
  assertTrue(punctuation.length > 0 && punctuation.every((chunk) => chunk.ftsScore === null), "punctuation only: the vector leg still answers");
  const stopwords = await retrieveForClinic(clinicA.id, "is it the");
  assertTrue(stopwords.length > 0 && stopwords.every((chunk) => chunk.ftsScore === null), "stopwords only: the same");
  assertTrue((await retrieveForClinic(clinicA.id, "  ")).length === 0, "blank: no results, no error");

  console.log("\n9. Text leg: whole messages, plurals, suffixes and typos:");
  /** Titles the text leg found, best first. */
  const textHits = async (message: string) =>
    (await retrieveForClinic(clinicA.id, message, { limit: 50 }))
      .filter((chunk) => chunk.ftsScore !== null)
      .sort((x, y) => (y.ftsScore ?? 0) - (x.ftsScore ?? 0))
      .map((chunk) => chunk.title);
  const show = (hits: string[]) => hits.slice(0, 4).join(" > ");
  const smallTalk = "Hello, how much notice do you need please?";

  const sentence = await textHits("Hello, how much is a platinum zirconia crown please? Thanks, I would like to know.");
  assertTrue(sentence[0]?.includes("Platin") === true, `the named treatment comes first (${show(sentence)})`);
  assertTrue(!sentence.includes(smallTalk), "an FAQ sharing only small talk is not matched");
  assertTrue((await textHits("Hello, how much please? Merhaba, thanks")).length === 0, "small talk alone matches nothing");

  const plural = await textHits("How much are zirconia crowns?");
  assertTrue(plural.includes("Aurora Zirconia Crown"), `plural "crowns" finds the Zirconia Crown (${show(plural)})`);
  // On its own, so "zirconia" can't be what matched.
  assertTrue((await textHits("crowns")).includes("Aurora Zirconia Crown"), '"crowns" alone finds it too');

  const suffixed = await textHits("Merhaba, implantın fiyatı ne kadar?");
  assertTrue(suffixed[0] === "Aurora Titanyum İmplantı", `Turkish "implantın" finds the Turkish implant first (${show(suffixed)})`);
  for (const word of ["implantları", "İmplantlar"]) {
    assertTrue((await textHits(word)).includes("Aurora Titanyum İmplantı"), `Turkish "${word}" finds it too`);
  }

  for (const [typo, title] of [["zirconya", "Aurora Zirconia Crown"], ["implnt", "Aurora Titanium Implant"], ["whitning", "Aurora Daylight Whitening"]] as const) {
    const hits = await textHits(typo);
    assertTrue(hits.includes(title), `typo "${typo}" finds ${title} (${show(hits)})`);
  }
  const arabic = await textHits("مرحبا، كم سعر الزراعة؟");
  assertTrue(arabic[0] === "هل زراعة الأسنان متوفرة في Aurora؟", "Arabic with a prefixed article finds the implant FAQ first");

  const lookalikes = await textHits("important plant payment brown prince");
  assertTrue(lookalikes.length === 0, `look-alike words match nothing (${lookalikes.length} hits)`);
  const operators = await textHits("O'Brien & co | !(zirconia) <-> 'x':* \\ https://x.example/?a=1&b=2");
  assertTrue(operators.length > 0, "search operators and quotes in a message are plain text, not syntax");
}

async function main(): Promise<void> {
  try {
    await run();
  } catch (err) {
    failures++;
    console.error(err);
  } finally {
    // Settled, not all: one failed cleanup must not skip the other.
    const cleanup = await Promise.allSettled([deleteFixtureClinic(clinicA), deleteFixtureClinic(clinicB)]);
    const left = await prisma.clinic.count({ where: { id: { in: [clinicA.id, clinicB.id] } } });
    console.log("\nCleanup:");
    assertTrue(cleanup.every((result) => result.status === "fulfilled") && left === 0, "both fixture clinics are deleted");
    await prisma.$disconnect();
  }
  console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
  if (failures > 0) process.exit(1);
}

void main();
