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
| Monitoring | Sentry |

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
npm run dev
```

Open [localhost:3000](http://localhost:3000) and sign in with the demo account.

`seed:demo` is safe to re-run. It resets the demo clinic and leaves every other clinic alone. Dates are relative to when it runs, so re-run it to refresh the "today" numbers.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run lint` | Run ESLint |
| `npx tsc --noEmit` | Check types |
| `npm run seed:demo` | Create or reset the demo clinic |
| `npm run db:seed` | Seed pipeline stages, sources and teams for the default clinic |
