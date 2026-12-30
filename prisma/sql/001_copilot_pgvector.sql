-- AI Intake Copilot, Phase 1 — pgvector + full-text columns and indexes.
--
-- Applied via `npx prisma db execute --file prisma/sql/001_copilot_pgvector.sql --schema prisma/schema.prisma`,
-- AFTER `npx prisma db push` has created the tables, and NOT via
-- `prisma migrate dev` — the live database has diverged from the 3 recorded
-- migrations, so Prisma would demand a full reset (see
-- add_scheduling_exclusion_constraint.sql, which found this). This is not a
-- tracked Prisma migration, just the raw SQL Prisma's schema language has no
-- way to express: the `vector` type, a generated tsvector, and HNSW.
--
-- Prisma tracks the column declarations (`Unsupported(...)` in
-- schema.prisma), so `db push` doesn't try to drop them. This file owns the
-- generated tsvector expression and the HNSW/GIN indexes. The GIN indexes are
-- also declared in schema.prisma, under the same names, because `db push`
-- drops them otherwise; it leaves the HNSW index alone.
--
-- On a new database the order is 000_copilot_extensions.sql, `db push`, this
-- file.
--
-- Idempotent: safe to re-run — every statement checks before it changes
-- anything.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 768, not the model's native 3072: pgvector's HNSW index caps at 2000
-- dimensions, so a 3072 column could never be indexed.
ALTER TABLE "knowledge_chunks"
  ADD COLUMN IF NOT EXISTS "embedding" vector(768);

-- Generated, so it can never drift from the text. 'simple' rather than a
-- language config: the column holds English, Turkish and Arabic rows, and no
-- single stemmer is right for all three.
-- On a new database `db push` has already created this as an ordinary column,
-- which nothing would ever fill. Replace it with the generated one.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = '"knowledge_chunks"'::regclass AND attname = 'searchVector'
      AND NOT attisdropped AND attgenerated = ''
  ) THEN
    ALTER TABLE "knowledge_chunks" DROP COLUMN "searchVector";
  END IF;
END $$;

ALTER TABLE "knowledge_chunks"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("content", ''))
  ) STORED;

-- Partial: rows without a vector are never searched by similarity.
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_hnsw
  ON "knowledge_chunks"
  USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE "embedding" IS NOT NULL;

CREATE INDEX IF NOT EXISTS knowledge_chunks_search_gin
  ON "knowledge_chunks" USING gin ("searchVector");

-- Keeps the tenant filter every query must carry cheap.
CREATE INDEX IF NOT EXISTS knowledge_chunks_clinic_source
  ON "knowledge_chunks" ("clinicId", "sourceKind");

CREATE INDEX IF NOT EXISTS clinic_faqs_question_trgm
  ON "clinic_faqs" USING gin ("question" gin_trgm_ops);
