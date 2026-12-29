# Dental Offer Generator

Clinics that treat international dental patients often juggle leads, treatment plans and follow-ups across spreadsheets and WhatsApp, so good leads go cold and quotes go out late. This app combines a tooth-by-tooth treatment planner that produces branded PDF offers with a CRM that shows the clinic owner which leads, and how much money, are being neglected.

## Live demo

**[dental-offer-generator.vercel.app](https://dental-offer-generator.vercel.app/)**

| Email | Password |
| --- | --- |
| `demo@dentaloffer.demo` | `DemoClinic2026!` |

Click **Try Demo Account** on the login page to fill these in, then sign in.

All demo data is synthetic. Outbound WhatsApp, SMS and email are simulated, and account changes, file uploads and data imports are disabled. The demo is shared, so you may see other visitors' edits until it is next reset.

**Worth a look:** the Owner Board you land on, then *Rescue leads* on it, then open a patient's treatment plan and export the PDF.

## Key features

**Treatment plans and offers**
- Interactive tooth chart using FDI notation, with each tooth's condition kept separate from its billable procedures
- Multi-visit pricing in minor currency units (GBP, EUR, USD), distinguishing the advertised discount from the one actually applied
- Server-rendered PDF offers in English, Turkish and Arabic, including right-to-left layout

**Owner board**
- Red, yellow or green status for each agent, based on missed response times and overdue follow-ups
- "Money on the table": the value of offers on neglected leads, with one click to reassign them to the best-performing agent
- A nightly audit that flags suspicious activity, such as calls marked answered that lasted a few seconds

**CRM and operations**
- Lead pipeline with tasks, call logging, response-time tracking and automatic unassignment of ignored leads
- Lead capture webhooks for Meta, Google and TikTok ads, with campaign attribution reports
- Patient records with duplicate detection and reversible merges
- Appointment scheduling with double-booking prevention enforced by the database, plus flights, hotels and transfers
- Expiring patient portal links for reviewing offers and submitting medical history
- WhatsApp, SMS and email messaging with consent checks, channel fallback and a monthly budget cap

**Platform**
- Clinic-scoped data, admin and agent roles, audit logging and login rate limiting
- English and Turkish interface

## Tech stack

| Area | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router, Server Actions), React 19, TypeScript |
| Styling and charts | Tailwind CSS 4, Recharts |
| State and forms | Zustand, React Hook Form, Zod |
| Database | PostgreSQL (Neon), Prisma 6 |
| Auth | NextAuth.js 4 (credentials, JWT sessions), bcrypt |
| Rate limiting | Upstash Redis |
| PDF | `@react-pdf/renderer` |
| i18n | next-intl |
| File storage | AWS S3 with presigned URLs |
| Monitoring | Sentry |
| Hosting | Vercel, including Vercel Cron |

## Local setup

You need Node.js 20.9 or later, a PostgreSQL database and a free [Upstash Redis](https://upstash.com/) database (sign-in is rate limited through it).

```bash
git clone https://github.com/Abdirabi11/Dental-Offer-Generator.git
cd Dental-Offer-Generator
cp .env.example .env      # then fill in the "Required" section
npm install

npx prisma db push        # create the tables
npx prisma db execute --file prisma/sql/add_scheduling_exclusion_constraint.sql --schema prisma/schema.prisma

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
| `npm run seed:demo` | Create or reset the demo clinic |
| `npm run db:seed` | Seed pipeline stages, sources and teams for the default clinic |
