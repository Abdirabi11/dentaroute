import "dotenv/config";
import { prisma } from "../lib/db";
import { seedCrm } from "./seed/crm";

// Same slug lib/auth.ts's self-healing admin guard (`ensureAdminAccountExists`)
// upserts on first login — keeping this seed script's clinic aligned with
// that one means CRM reference data lands on the clinic the app's own
// bootstrap flow actually creates, instead of an orphaned duplicate.
const DEFAULT_CLINIC_SLUG = "default-clinic";
const DEFAULT_CLINIC_NAME = "Europe Dental Clinic";

async function main(): Promise<void> {
  const clinic = await prisma.clinic.upsert({
    where: { slug: DEFAULT_CLINIC_SLUG },
    update: {},
    create: { slug: DEFAULT_CLINIC_SLUG, name: DEFAULT_CLINIC_NAME },
  });

  await seedCrm(clinic.id);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err: unknown) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
