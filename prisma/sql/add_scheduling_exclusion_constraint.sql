-- Task 4.3 — Appointment Scheduling: double-booking prevention.
--
-- Applied via `npx prisma db execute --file prisma/sql/add_scheduling_exclusion_constraint.sql --schema prisma/schema.prisma`,
-- NOT via `prisma migrate dev` — see the note in prisma/schema.prisma above
-- `model AppointmentResource` and this repo's own migration-drift finding
-- (`npx prisma migrate dev --create-only` reported the live database has
-- diverged so far from the 3 recorded migrations, all schema changes since
-- have gone through `db push`, that Prisma refused to proceed without a
-- full database reset). This file is applied directly instead, and is not
-- tracked in prisma/migrations/ — it is not a real Prisma migration, just
-- the raw SQL Prisma's schema language has no way to express natively
-- (a Postgres exclusion constraint).
--
-- Idempotent: safe to re-run — `CREATE EXTENSION IF NOT EXISTS` and a
-- `DROP CONSTRAINT IF EXISTS` before the `ADD CONSTRAINT` make this a
-- no-op the second time, rather than an error.

-- `startsAt`/`endsAt` are Postgres `timestamp without time zone` (Prisma's
-- own default column type for `DateTime`, matching every other DateTime
-- column in this schema — none of them use `@db.Timestamptz`), even though
-- this app's own convention (see the schema's own "all instants in UTC"
-- rule) is that the stored value always IS a UTC instant. `tstzrange()`
-- needs real `timestamptz` inputs; casting a naive timestamp with a bare
-- `::timestamptz` implicitly trusts the connecting session's own `timezone`
-- setting to interpret it correctly (confirmed GMT for this database today
-- — but a constraint this load-bearing shouldn't depend on staying that
-- way). `AT TIME ZONE 'UTC'` makes that interpretation explicit and
-- connection-independent instead.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "appointment_resources" DROP CONSTRAINT IF EXISTS overlapping_resource;

ALTER TABLE "appointment_resources"
  ADD CONSTRAINT overlapping_resource
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tstzrange("startsAt" AT TIME ZONE 'UTC', "endsAt" AT TIME ZONE 'UTC') WITH &&
  );
