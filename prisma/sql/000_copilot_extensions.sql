-- AI Intake Copilot — Postgres extensions, needed BEFORE `npx prisma db push`
-- on a new database: schema.prisma uses the `vector` type and a trigram index,
-- and a push can't create either without them.
--
-- Applied via `npx prisma db execute --file prisma/sql/000_copilot_extensions.sql --schema prisma/schema.prisma`,
-- not as a migration, for the reason given in 001_copilot_pgvector.sql.
-- Idempotent: safe to re-run.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
