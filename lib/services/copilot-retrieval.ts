import { type KnowledgeSourceKind, Prisma } from "@prisma/client";
import { getEmbeddingProvider } from "@/lib/ai";
import { AiProviderError } from "@/lib/ai/provider";
import { toVectorLiteral } from "@/lib/ai/vector";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Tenant-isolated hybrid retrieval over `knowledge_chunks` (RULES.md §1).
 * Proven by copilot-retrieval.isolation.smoketest.ts.
 * ---------------------------------------------------------------------- */

export interface RetrievedChunk {
  id: string;
  title: string;
  content: string;
  priceMinor: number | null;
  currency: string | null;
  sourceKind: KnowledgeSourceKind;
  /** The row the chunk was built from, e.g. the Service id. */
  sourceId: string;
  /** Reciprocal Rank Fusion score; results are ordered by it. */
  rrf: number;
  /** Cosine similarity. Null when only the text leg found the chunk. */
  vectorScore: number | null;
  /** Sum over the matched query words of match quality / (how many of the
   * clinic's chunks match that word). Null when only the vector leg found it. */
  ftsScore: number | null;
}

export interface RetrieveOptions {
  /** Default 6. */
  limit?: number;
  /** Only consider these chunks. Narrows the clinic's own chunks, never
   * widens them: another clinic's id simply matches nothing. */
  chunkIds?: string[];
  signal?: AbortSignal;
  /** Called once the query is embedded, just before the search starts. */
  onEmbedded?: (dimensions: number) => void;
}

const DEFAULT_LIMIT = 6;
const CANDIDATES_PER_LEG = 20;
export const RRF_K = 60;
const EMBED_TIMEOUT_MS = 10_000;

/**
 * Minimum trigram `similarity` for two words to count as the same word spelled
 * differently. Measured on real pairs: typos such as "zirconya"/"zirconia",
 * "implnt"/"implant" and "warrenty"/"warranty" score 0.50 or more, while
 * different words such as "plant"/"implant" (0.40), "price"/"prince" (0.44)
 * and "treat"/"treatment" (0.45) stay below. `word_similarity` can't separate
 * these: it scores "plant"/"implant" and "zirconya"/"zirconia" both 0.67.
 */
const FUZZY_THRESHOLD = 0.5;
/** Shorter words have too few trigrams: "star"/"start" scores 0.57. */
const FUZZY_MIN_LENGTH = 5;
const STEM_QUALITY = 0.9;
/** Multiplies the similarity, so a fuzzy match always ranks below a stem. */
const FUZZY_QUALITY = 0.8;

/** Conversational words that Postgres's stopword lists lack (it ships none at
 * all for Arabic). Without these, a greeting that one FAQ happens to contain
 * would count as a rare, and so important, word. */
const FILLER_WORDS = [
  ...["hello", "hi", "hey", "dear", "please", "thanks", "thank", "much", "many", "would", "could", "like", "want", "need", "know", "tell", "get"],
  ...["merhaba", "selam", "selamlar", "lütfen", "teşekkür", "teşekkürler", "kadar", "istiyorum", "istiyoruz", "var", "yok", "olur", "acaba", "bilgi"],
  ...["مرحبا", "السلام", "عليكم", "شكرا", "كم", "هل", "ما", "ماذا", "كيف", "في", "من", "على", "عن", "الى", "إلى", "مع", "هو", "هي", "هذا", "هذه", "أنا", "انا", "أريد", "اريد", "لو", "سمحت", "فضلك", "أو", "و"],
  ...["hallo", "bitte", "danke", "viel", "möchte", "bonjour", "merci", "combien", "voudrais", "graag", "hoeveel", "bedankt", "alstublieft"],
];

/** The stems of `word`, each tagged with its dictionary so that stems are only
 * compared within one language. Very short stems collide too easily. */
const STEMS_OF_WORD = Prisma.sql`ARRAY(
  SELECT dictionary::text || ':' || stem
  FROM unnest(ARRAY['english_stem', 'turkish_stem', 'german_stem', 'french_stem', 'dutch_stem', 'arabic_stem']::regdictionary[]) AS dictionary,
       unnest(ts_lexize(dictionary, word)) AS stem
  WHERE length(stem) >= 3
)`;

/** One row per trigram of each word in the CTE that is long enough to be
 * matched fuzzily. Numbers are excluded: a similar price is a wrong price. */
const trigramsOf = (cte: "query_words" | "vocabulary") => Prisma.sql`
  SELECT word, cardinality(show_trgm(word)) AS size, unnest(show_trgm(word)) AS trigram
  FROM ${cte === "query_words" ? Prisma.sql`query_words` : Prisma.sql`vocabulary`}
  WHERE length(word) >= ${FUZZY_MIN_LENGTH}::int AND word !~ '[0-9]'`;

interface HybridQueryInput {
  query: string;
  queryVector: number[];
  /** Only chunks embedded by this model: other models' vectors aren't comparable. */
  embeddingModel: string;
  limit?: number;
  chunkIds?: string[];
}

/**
 * The one hybrid statement. Exported so the isolation test can EXPLAIN
 * exactly what production runs.
 *
 * `clinic_vectors` is MATERIALIZED on purpose. Ordering the table by distance
 * directly would let Postgres use the HNSW index, which picks its nearest
 * neighbours across ALL clinics and applies `clinicId` afterwards: other
 * tenants' chunks would use up the candidates, and a clinic could get few or
 * no results. Filtering first and measuring exactly is cheap for the few
 * hundred chunks one clinic has.
 *
 * The text leg matches ANY word of the query, since a patient's whole message
 * never has every word in one chunk. A query word matches a chunk word that is
 * identical, shares a stem in some language ("crowns"/"crown"), or is spelled
 * alike ("zirconya"/"zirconia"), in descending order of quality. It reads the
 * words out of `searchVector` rather than using `@@`, which can only match
 * exactly. Filler is kept down by dropping stopwords and `FILLER_WORDS`, and
 * by dividing a word's weight by the number of the clinic's chunks it matches.
 *
 * A query with no searchable words matches nothing here, so the vector leg
 * answers alone.
 */
export function buildHybridQuery(clinicId: string, input: HybridQueryInput): Prisma.Sql {
  const queryVector = toVectorLiteral(input.queryVector);
  const onlyChunkIds = input.chunkIds ? Prisma.sql`AND "id" = ANY(${input.chunkIds}::text[])` : Prisma.empty;

  return Prisma.sql`
    WITH clinic_vectors AS MATERIALIZED (
      SELECT "id", "embedding" <=> ${queryVector}::vector AS distance
      FROM "knowledge_chunks"
      WHERE "clinicId" = ${clinicId}
        AND "embedding" IS NOT NULL
        AND "embeddingModel" = ${input.embeddingModel}
        ${onlyChunkIds}
    ),
    vec AS (
      SELECT "id", 1 - distance AS score, ROW_NUMBER() OVER (ORDER BY distance, "id") AS rank
      FROM clinic_vectors
      ORDER BY rank
      LIMIT ${CANDIDATES_PER_LEG}
    ),
    query_words AS MATERIALIZED (
      SELECT word, ${STEMS_OF_WORD} AS stems
      FROM unnest(tsvector_to_array(to_tsvector('simple', ${input.query}))) AS word
      WHERE word <> ALL(${FILLER_WORDS}::text[])
        -- ts_lexize gives an empty array for a stopword.
        AND NOT EXISTS (
          SELECT 1
          FROM unnest(ARRAY['english_stem', 'turkish_stem', 'german_stem', 'french_stem', 'dutch_stem']::regdictionary[]) AS dictionary
          WHERE ts_lexize(dictionary, word) = '{}'
        )
    ),
    clinic_words AS MATERIALIZED (
      SELECT "id", unnest(tsvector_to_array("searchVector")) AS word
      FROM "knowledge_chunks"
      WHERE "clinicId" = ${clinicId}
        ${onlyChunkIds}
    ),
    vocabulary AS MATERIALIZED (
      SELECT word, ${STEMS_OF_WORD} AS stems
      FROM (SELECT DISTINCT word FROM clinic_words) AS words
    ),
    word_pairs AS (
      SELECT word AS query_word, word AS chunk_word, 1::float8 AS quality
      FROM query_words JOIN vocabulary USING (word)
      UNION ALL
      SELECT q.word, v.word, ${STEM_QUALITY}::float8
      FROM (SELECT word, unnest(stems) AS stem FROM query_words) AS q
      JOIN (SELECT word, unnest(stems) AS stem FROM vocabulary) AS v USING (stem)
      UNION ALL
      SELECT query_word, chunk_word, ${FUZZY_QUALITY}::float8 * similarity
      FROM (
        -- pg_trgm's similarity(): shared trigrams / all distinct trigrams.
        -- Joining on the trigram itself only ever looks at words that share
        -- one; calling similarity() on every pair is many times slower.
        SELECT q.word AS query_word, v.word AS chunk_word,
               COUNT(*)::float8 / (q.size + v.size - COUNT(*)) AS similarity
        FROM (${trigramsOf("query_words")}) AS q
        JOIN (${trigramsOf("vocabulary")}) AS v USING (trigram)
        GROUP BY q.word, q.size, v.word, v.size
      ) AS spelled_alike
      WHERE similarity >= ${FUZZY_THRESHOLD}::float8
    ),
    chunk_matches AS (
      SELECT "id", query_word, MAX(quality) AS quality
      FROM clinic_words
      JOIN word_pairs ON chunk_word = word
      GROUP BY "id", query_word
    ),
    weighted_matches AS (
      SELECT "id", quality / COUNT(*) OVER (PARTITION BY query_word) AS weight
      FROM chunk_matches
    ),
    fts AS (
      SELECT "id", SUM(weight) AS score, ROW_NUMBER() OVER (ORDER BY SUM(weight) DESC, "id") AS rank
      FROM weighted_matches
      GROUP BY "id"
      ORDER BY rank
      LIMIT ${CANDIDATES_PER_LEG}
    )
    SELECT c."id", c."title", c."content", c."priceMinor", c."currency",
           c."sourceKind"::text AS "sourceKind", c."sourceId",
           (COALESCE(1.0 / (${RRF_K}::int + vec.rank), 0) + COALESCE(1.0 / (${RRF_K}::int + fts.rank), 0))::float8 AS "rrf",
           vec.score::float8 AS "vectorScore",
           fts.score::float8 AS "ftsScore"
    FROM "knowledge_chunks" c
    LEFT JOIN vec ON vec."id" = c."id"
    LEFT JOIN fts ON fts."id" = c."id"
    WHERE c."clinicId" = ${clinicId} AND (vec."id" IS NOT NULL OR fts."id" IS NOT NULL)
    ORDER BY "rrf" DESC, c."id"
    LIMIT ${input.limit ?? DEFAULT_LIMIT}`;
}

/** The clinic's chunks most relevant to `query`, best first. */
export async function retrieveForClinic(clinicId: string, query: string, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
  if (!query.trim()) return [];

  const provider = getEmbeddingProvider(clinicId);
  const [queryVector] = await provider.embed([query], {
    signal: opts.signal ?? AbortSignal.timeout(EMBED_TIMEOUT_MS),
    taskType: "QUERY",
  });
  if (!queryVector) throw new AiProviderError("No vector returned for the query", "INVALID_RESPONSE");
  opts.onEmbedded?.(queryVector.length);

  return prisma.$queryRaw<RetrievedChunk[]>(
    buildHybridQuery(clinicId, { query, queryVector, embeddingModel: provider.model, limit: opts.limit, chunkIds: opts.chunkIds }),
  );
}
