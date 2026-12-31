import { createHash } from "node:crypto";
import { type KnowledgeSourceKind, Prisma } from "@prisma/client";
import { getEmbeddingProvider } from "@/lib/ai";
import { AiProviderError } from "@/lib/ai/provider";
import { toVectorLiteral } from "@/lib/ai/vector";
import { VISUAL_TYPE_LABELS } from "@/lib/catalog-visual-types";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * The copilot's knowledge index: turns a clinic's services, prices, FAQs and
 * hotels into embedded `KnowledgeChunk` rows. Source rows stay authoritative.
 *
 * POLICY has no source yet: no table in this schema holds warranty, payment
 * or travel terms, so clinics record those as FAQs for now.
 * ---------------------------------------------------------------------- */

export interface ChunkDraft {
  sourceKind: KnowledgeSourceKind;
  sourceId: string;
  chunkIndex: number;
  locale: string;
  title: string;
  content: string;
  priceMinor: number | null;
  currency: string | null;
  contentHash: string;
}

/** `chunkIndex` per service locale. Stored in the database: append only,
 * never reorder. */
const SERVICE_LOCALES = [
  { locale: "en", field: "nameEn", priceLabel: "Price" },
  { locale: "tr", field: "nameTr", priceLabel: "Fiyat" },
  { locale: "ar", field: "nameAr", priceLabel: "السعر" },
  { locale: "de", field: "nameDe", priceLabel: "Preis" },
  { locale: "fr", field: "nameFr", priceLabel: "Prix" },
] as const;

const EMBED_BATCH_SIZE = 100;
const EMBED_TIMEOUT_MS = 30_000;

function toChunk(draft: Omit<ChunkDraft, "contentHash">): ChunkDraft {
  const contentHash = createHash("sha256")
    .update([draft.sourceKind, draft.sourceId, draft.chunkIndex, draft.content].join("|"))
    .digest("hex");
  return { ...draft, contentHash };
}

function joinLines(...lines: (string | null | undefined)[]): string {
  return lines.filter(Boolean).join("\n");
}

/** Plain "650.00 GBP" in every locale: unambiguous for the model, and
 * `currency` is a free string on CatalogItem that Intl might reject. */
function priceLine(label: string, priceMinor: number, currency: string): string {
  return `${label}: ${(priceMinor / 100).toFixed(2)} ${currency}`;
}

function categoryOf(visualType: string): string | null {
  return visualType === "none" ? null : (VISUAL_TYPE_LABELS[visualType] ?? visualType.toLowerCase().replaceAll("_", " "));
}

/** Every chunk the clinic should have right now. Reads only. */
export async function buildChunksForClinic(clinicId: string): Promise<ChunkDraft[]> {
  const [services, catalogItems, faqs, hotels] = await Promise.all([
    prisma.service.findMany({ where: { clinicId, isActive: true }, include: { catalogItem: true }, orderBy: { sortOrder: "asc" } }),
    // No Service at all, not "no active one": deactivating a service must
    // not bring its price back through the catalogue.
    prisma.catalogItem.findMany({ where: { clinicId, services: { none: { clinicId } } }, orderBy: { createdAt: "asc" } }),
    prisma.clinicFaq.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } }),
    prisma.hotel.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } }),
  ]);

  const chunks: ChunkDraft[] = [];

  for (const service of services) {
    // `catalogItemId` is a bare foreign key that nothing checks against the
    // clinic, so another tenant's price must be filtered out here.
    const item = service.catalogItem?.clinicId === clinicId ? service.catalogItem : null;
    for (const [chunkIndex, { locale, field, priceLabel }] of SERVICE_LOCALES.entries()) {
      const name = service[field]?.trim();
      if (!name) continue;
      chunks.push(
        toChunk({
          sourceKind: "SERVICE",
          sourceId: service.id,
          chunkIndex,
          locale,
          title: name,
          content: joinLines(name, item && categoryOf(item.visualType), item?.name, item && priceLine(priceLabel, item.priceMinor, item.currency)),
          priceMinor: item?.priceMinor ?? null,
          currency: item?.currency ?? null,
        }),
      );
    }
  }

  for (const item of catalogItems) {
    chunks.push(
      toChunk({
        sourceKind: "CATALOG_ITEM",
        sourceId: item.id,
        chunkIndex: 0,
        locale: "en",
        title: item.name,
        content: joinLines(item.name, categoryOf(item.visualType), priceLine("Price", item.priceMinor, item.currency)),
        priceMinor: item.priceMinor,
        currency: item.currency,
      }),
    );
  }

  for (const faq of faqs) {
    chunks.push(
      toChunk({
        sourceKind: "FAQ",
        sourceId: faq.id,
        chunkIndex: 0,
        locale: faq.locale,
        title: faq.question,
        content: joinLines(faq.question, faq.answer),
        priceMinor: null,
        currency: null,
      }),
    );
  }

  for (const hotel of hotels) {
    // A rate with no currency can't be quoted, so it isn't indexed.
    const rate = hotel.nightlyRate !== null && hotel.currency ? { priceMinor: hotel.nightlyRate, currency: hotel.currency } : null;
    chunks.push(
      toChunk({
        sourceKind: "HOTEL",
        sourceId: hotel.id,
        chunkIndex: 0,
        locale: "en",
        title: hotel.name,
        content: joinLines(hotel.name, hotel.stars ? `${hotel.stars}-star hotel` : null, hotel.city, rate && priceLine("Price per night", rate.priceMinor, rate.currency)),
        priceMinor: rate?.priceMinor ?? null,
        currency: rate?.currency ?? null,
      }),
    );
  }

  return chunks;
}

export interface UpsertResult {
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
}

const chunkKey = (chunk: Pick<ChunkDraft, "sourceKind" | "sourceId" | "chunkIndex">) =>
  `${chunk.sourceKind}|${chunk.sourceId}|${chunk.chunkIndex}`;

/**
 * Writes chunks, skipping unchanged ones. A changed `contentHash` marks the
 * row for re-embedding; a metadata-only change (an FAQ's locale) does not.
 *
 * `pruneMissing` also deletes the clinic's chunks that aren't in `chunks`, so
 * a removed service can't still be quoted. Only pass it with the complete
 * output of `buildChunksForClinic`.
 */
export async function upsertChunks(clinicId: string, chunks: ChunkDraft[], opts: { pruneMissing?: boolean } = {}): Promise<UpsertResult> {
  const existing = await prisma.knowledgeChunk.findMany({ where: { clinicId } });
  const existingByKey = new Map(existing.map((row) => [chunkKey(row), row]));

  const toCreate: ChunkDraft[] = [];
  const updates: Prisma.PrismaPromise<unknown>[] = [];
  for (const chunk of chunks) {
    const row = existingByKey.get(chunkKey(chunk));
    if (!row) {
      toCreate.push(chunk);
      continue;
    }
    const contentChanged = row.contentHash !== chunk.contentHash;
    const metadataChanged =
      row.locale !== chunk.locale || row.title !== chunk.title || row.priceMinor !== chunk.priceMinor || row.currency !== chunk.currency;
    if (!contentChanged && !metadataChanged) continue;
    updates.push(
      prisma.knowledgeChunk.updateMany({
        where: { id: row.id, clinicId },
        data: { ...chunk, ...(contentChanged ? { embeddedAt: null } : {}) },
      }),
    );
  }

  const wanted = new Set(chunks.map(chunkKey));
  const staleIds = opts.pruneMissing ? existing.filter((row) => !wanted.has(chunkKey(row))).map((row) => row.id) : [];

  await prisma.$transaction([
    prisma.knowledgeChunk.deleteMany({ where: { clinicId, id: { in: staleIds } } }),
    // skipDuplicates: a concurrent reindex may have just created the same row.
    prisma.knowledgeChunk.createMany({ data: toCreate.map((chunk) => ({ clinicId, ...chunk })), skipDuplicates: true }),
    ...updates,
  ]);

  return {
    created: toCreate.length,
    updated: updates.length,
    unchanged: chunks.length - toCreate.length - updates.length,
    removed: staleIds.length,
  };
}

/** Queues every chunk of the clinic for re-embedding (`--full`). */
export async function markAllPending(clinicId: string): Promise<void> {
  await prisma.knowledgeChunk.updateMany({ where: { clinicId }, data: { embeddedAt: null } });
}

/**
 * Embeds every waiting chunk and returns how many were written. Waiting means
 * never embedded, changed since, or embedded by a different model than the
 * one configured now. Each batch commits separately, so after a provider
 * error the next call carries on where this one stopped.
 */
export async function embedPending(clinicId: string): Promise<{ embedded: number; model: string }> {
  const provider = getEmbeddingProvider(clinicId);
  let embedded = 0;

  for (;;) {
    const pending = await prisma.$queryRaw<{ id: string; content: string; contentHash: string }[]>`
      SELECT "id", "content", "contentHash"
      FROM "knowledge_chunks"
      WHERE "clinicId" = ${clinicId}
        AND ("embedding" IS NULL OR "embeddedAt" IS NULL OR "embeddingModel" IS DISTINCT FROM ${provider.model})
      ORDER BY "id"
      LIMIT ${EMBED_BATCH_SIZE}`;
    if (pending.length === 0) return { embedded, model: provider.model };

    const vectors = await provider.embed(
      pending.map((chunk) => chunk.content),
      { signal: AbortSignal.timeout(EMBED_TIMEOUT_MS), taskType: "DOCUMENT" },
    );
    if (vectors.length !== pending.length) {
      throw new AiProviderError(`Expected ${pending.length} vectors, got ${vectors.length}`, "INVALID_RESPONSE");
    }

    // Matching on contentHash skips a chunk edited while it was being
    // embedded: it stays pending rather than getting its old text's vector.
    const rows = pending.map((chunk, i) => Prisma.sql`(${chunk.id}::text, ${chunk.contentHash}::text, ${toVectorLiteral(vectors[i])}::vector)`);
    const written = await prisma.$queryRaw<{ id: string }[]>`
      UPDATE "knowledge_chunks" AS c
      SET "embedding" = v."embedding",
          "embeddedAt" = NOW() AT TIME ZONE 'UTC',
          "embeddingModel" = ${provider.model}
      FROM (VALUES ${Prisma.join(rows)}) AS v ("id", "contentHash", "embedding")
      WHERE c."clinicId" = ${clinicId} AND c."id" = v."id" AND c."contentHash" = v."contentHash"
      RETURNING c."id"`;
    embedded += written.length;
    // Every chunk changed mid-flight. Stop rather than spin on the provider.
    if (written.length === 0) return { embedded, model: provider.model };
  }
}

export interface IndexStats {
  total: number;
  embedded: number;
  pending: number;
  lastEmbeddedAt: Date | null;
  bySourceKind: { sourceKind: KnowledgeSourceKind; total: number; embedded: number }[];
}

export async function getIndexStats(clinicId: string): Promise<IndexStats> {
  const bySourceKind = await prisma.$queryRaw<{ sourceKind: KnowledgeSourceKind; total: number; embedded: number; lastEmbeddedAt: Date | null }[]>`
    SELECT "sourceKind"::text AS "sourceKind",
           COUNT(*)::int AS "total",
           COUNT(*) FILTER (WHERE "embedding" IS NOT NULL AND "embeddedAt" IS NOT NULL)::int AS "embedded",
           MAX("embeddedAt") AS "lastEmbeddedAt"
    FROM "knowledge_chunks"
    WHERE "clinicId" = ${clinicId}
    GROUP BY "sourceKind"
    ORDER BY "sourceKind"`;

  const total = bySourceKind.reduce((sum, row) => sum + row.total, 0);
  const embedded = bySourceKind.reduce((sum, row) => sum + row.embedded, 0);
  const times = bySourceKind.flatMap((row) => (row.lastEmbeddedAt ? [row.lastEmbeddedAt.getTime()] : []));
  return {
    total,
    embedded,
    pending: total - embedded,
    lastEmbeddedAt: times.length > 0 ? new Date(Math.max(...times)) : null,
    bySourceKind: bySourceKind.map(({ sourceKind, total, embedded }) => ({ sourceKind, total, embedded })),
  };
}
