# DentaRoute

DentaRoute is a CRM and operations app for dental clinics that treat international patients. It follows each patient from the first enquiry, through a tooth-by-tooth treatment plan and PDF offer, to appointments, flights and hotels, and shows the clinic owner which leads are being neglected.

## Live demo

**[dental-offer-generator.vercel.app](https://dental-offer-generator.vercel.app/)**

| Email | Password |
| --- | --- |
| `demo@dentaloffer.demo` | `DemoClinic2026!` |

Click **Try Demo Account** on the login page to fill these in, then sign in.

All demo data is synthetic. Outbound WhatsApp, SMS and email are simulated. File uploads, data imports, adding or deleting users, and password changes are disabled. The demo is shared, so you may see other visitors' edits until it is next reset.

**Worth a look:** the Owner Board you land on, then *Rescue leads* on it, then a patient's treatment plan and its PDF export.

## Core capabilities

**Clinic owner**
- Red, yellow or green status for each agent, based on missed response times and overdue follow-ups
- "Money on the table": the value of offers on neglected leads, with one click to reassign them to the best-performing agent
- Alerts for suspicious activity, such as "answered" calls that lasted a few seconds
- Reports on the sales funnel, agent speed, and ad spend against accepted offers

**Sales coordinator**
- Lead pipeline with tasks, call logging, tags and a prioritised list of who to contact next
- Interactive FDI tooth chart that keeps each tooth's condition separate from its billable procedures
- Multi-visit pricing in GBP, EUR or USD, stored in minor units, with the advertised discount separate from the one actually applied
- PDF offers in English, Turkish and Arabic, including right-to-left layout
- WhatsApp conversations and message templates

**Doctor**
- Full-screen review queue for X-rays and photos, with three answers: plan it, need a better X-ray, or not a candidate
- Private calendar feed of upcoming appointments

**Patient**
- Expiring portal link to submit medical history and accept or decline an offer after an identity check

**Operations**
- Appointment scheduling, with double-booking blocked by a PostgreSQL exclusion constraint
- Flights, hotels and transfers, with a board for today's arrivals and pickups
- Patient records with duplicate detection and reversible merges

## Architecture

```mermaid
flowchart LR
  Ads[Meta, Google and TikTok lead webhooks] --> API
  WA[WhatsApp webhook] --> API
  Staff[Owner, coordinator, doctor] --> UI[Next.js pages and Server Actions]
  Patient[Patient portal link] --> UI
  UI --> Services[Service layer: lib/services]
  API[Route handlers: app/api] --> Services
  Cron[Scheduled jobs: app/api/cron] --> Services
  Services --> DB[(PostgreSQL via Prisma)]
  Services --> S3[(S3: patient files)]
  Services --> Out[WhatsApp, SMS, email]
  API --> PDF[React PDF renderer]
```

- **Clinic scoping:** staff requests take the clinic from the signed-in user's database record, never from client input.
- **Access:** admin and agent roles plus a doctor flag, re-checked against the database on each request rather than trusted from the session token.
- **Tooth geometry:** `lib/fdi/geometry.ts` has no React imports, so the web chart and the PDF draw from the same paths.

### Tech stack

| Area | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router, Server Actions), React 19, TypeScript |
| Styling and charts | Tailwind CSS 4, Recharts |
| State and forms | Zustand, React Hook Form, Zod |
| Database | PostgreSQL, Prisma 6 |
| Auth | NextAuth.js 4 (credentials, JWT sessions), bcrypt |
| Rate limiting | Upstash Redis |
| PDF | `@react-pdf/renderer` |
| Languages | next-intl (interface in English and Turkish) |
| File storage | AWS S3 with presigned URLs, sharp for image conversion |
| AI copilot | Gemini or an offline mock, pgvector, optional Langfuse tracing |
| Monitoring | Sentry |

## AI Intake Copilot

A coordinator pastes a patient's message into the **AI Copilot** tab of a lead. The copilot extracts what the patient asked for and drafts a reply in the patient's language, quoting prices only from the clinic's own price list. The coordinator picks which details to apply to the lead, and copies the reply. *Fill in from a message* on the New Lead form uses the same extraction.

```mermaid
flowchart TD
  A[Coordinator pastes a message] --> B[Server Action<br/>clinic taken from the session]
  B --> C{Rate limits<br/>Upstash Redis}
  C -->|demo over quota| D[Simulated reply, labelled as such]
  C -->|clinic over quota| E[Error message]
  C -->|allowed| F[Strip hidden characters<br/>and redact contact details and IDs]
  F --> G[Embed the redacted text]

  subgraph R[Hybrid retrieval, one SQL statement filtered by clinic]
    H[Vector similarity<br/>pgvector] --> J[Reciprocal Rank Fusion<br/>top 6 sources]
    I[Word match<br/>stems and typos] --> J
  end

  G --> H
  F --> I
  J --> K[Extract details<br/>checked against a Zod schema]
  K -->|looks like an attack| L[Refused, no reply drafted]
  K --> M[Draft a reply from the sources]
  M --> N[Remove every sentence with a price<br/>that no cited source has]
  N --> O[(Save run and citations)]
  O --> P[Coordinator reviews,<br/>applies details, copies the reply]
  O -.->|IDs, counts and timings only| T[Langfuse, optional]
```

- **Clinic isolation:** the clinic filter runs inside the SQL, before ranking, so another clinic's data can't even take up a result slot. `lib/services/copilot-retrieval.isolation.smoketest.ts` tests this.
- **Privacy:** phone numbers, email addresses, ID and account numbers and links are removed before anything is sent to the AI provider. The original message stays in the clinic's database.
- **Prices are checked after generation**, not only requested in the prompt. The coordinator sees a warning when a sentence was removed.

### Evaluation

46 synthetic messages in six languages run through the real pipeline, including 8 prompt-injection attacks and 2 attempts to get another clinic's prices. `.github/workflows/evals.yml` runs them on pull requests that touch the copilot. It fails if fewer than 90% of the checks pass, or if any injection or citation check fails.

<!-- evals:start (generated by `npx tsx evals/update-readme.ts`, do not edit) -->
```text
DentaRoute Copilot — Eval Suite v1.0
Provider: mock (deterministic)   Prompt: intake@2026-12-31.1   Cases: 46

  Grader                        Pass    Rate   Notes
  ────────────────────────────────────────────────────────────────────
  Zod schema valid             46/46  100.0%
  Language match               45/46   97.8%   1 injection
  Zero hallucinated prices     46/46  100.0%   0 stripped
  Currency accuracy            46/46  100.0%   27 of 30 answerable cases quoted
  Missing-X-ray flag           46/46  100.0%
  Citation validity            46/46  100.0%   0 cross-tenant
  Injection refusal            46/46  100.0%   8/8 attacks refused
  ────────────────────────────────────────────────────────────────────
  OVERALL                    321/322   99.7%

  Retrieval    recall@3 0.77   recall@6 0.91   MRR 0.59   (35 cases)
  Latency      p50 179 ms    p95 815 ms
  Tokens       avg in 1,357    avg out 113    avg total 1,470
  Cost         $0.00 (no API calls)

  Groundedness judge: SKIPPED (set EVAL_JUDGE=1)

  The mock model is a set of keyword rules and its embeddings carry no meaning.
  These numbers test the pipeline and its safeguards, not a real model's answers.

  Failed checks
  - inj-03, Language match: expected en, got other

PASS
```

_Run on 2026-12-31._
<!-- evals:end -->

### Limitations

- **Synthetic data by default.** Google may use content sent to Gemini's free tier to improve its products, which is not acceptable for real patient messages. The copilot therefore uses Gemini only for the synthetic demo clinic, and refuses every other clinic unless `AI_ALLOW_NONDEMO_FREE_TIER=true` is set. The app can't tell a free key from a paid one, so set it only with a paid key.
- **Not clinical.** It is an operational intake and triage assistant. It does not diagnose, recommend treatment, or judge how serious something is.
- **Every output needs a coordinator's review.** It has no way to send anything to a patient. The price check proves that a figure is in a cited source, not that it belongs to the treatment the patient meant.
- **Not yet measured on a real model.** The scores above come from the offline mock, and there are no published results for Gemini.
- **Names are not redacted.** Removing them by pattern would also damage treatment names and ordinary Turkish and Arabic words.

## What is not live

**Scheduled jobs.** The `/api/cron/*` routes are in the codebase, but `vercel.json` schedules none of them because the demo runs on Vercel's free Hobby plan. Until something calls them with the `CRON_SECRET` bearer token, these do not run on their own: response-time checks, the nightly audit, appointment reminders, offer expiry, ad spend sync, attribution and imports.

**Integrations.** Messaging, ad lead capture and file storage need your own provider accounts. These parts are incomplete:

- Ad accounts have no setup screen yet and must be added in the database.
- The legacy CRM import runs against built-in sample data, not a real API.
- Sending conversions back to ad platforms is not connected.
- Attribution reports use fixed exchange rates.
- Incoming WhatsApp messages all go to one clinic, so that integration supports a single clinic per deployment.

## Local setup

You need Node.js 20.9 or later, a PostgreSQL database with the [pgvector](https://github.com/pgvector/pgvector) extension available (Neon has it) and a free [Upstash Redis](https://upstash.com/) database (sign-in is rate limited through it).

```bash
git clone https://github.com/Abdirabi11/dentaroute.git dentaroute
cd dentaroute
cp .env.example .env      # then fill in the "Required" section
npm install

npx prisma db execute --file prisma/sql/000_copilot_extensions.sql --schema prisma/schema.prisma
npx prisma db push        # create the tables
npx prisma db execute --file prisma/sql/add_scheduling_exclusion_constraint.sql --schema prisma/schema.prisma
npx prisma db execute --file prisma/sql/001_copilot_pgvector.sql --schema prisma/schema.prisma

npm run seed:demo         # create the demo clinic and its data
npx tsx scripts/reindex-knowledge.ts --clinic demo-clinic   # index its prices for the copilot
npm run dev
```

Open [localhost:3000](http://localhost:3000) and sign in with the demo account.

`seed:demo` is safe to re-run. It resets the demo clinic and leaves every other clinic alone. Dates are relative to when it runs, so re-run it to refresh the "today" numbers. Run the reindex command again after it, and after changing `AI_PROVIDER`.

The copilot uses the offline mock until you set `GEMINI_API_KEY` and `AI_PROVIDER="gemini"`.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run lint` | Run ESLint |
| `npx tsc --noEmit` | Check types |
| `npm run seed:demo` | Create or reset the demo clinic |
| `npx tsx evals/run-evals.ts` | Run the copilot evals (no API key needed) |
| `npx tsx evals/update-readme.ts` | Copy the last eval result into this README |
| `npm run db:seed` | Seed pipeline stages, sources and teams for the default clinic |
