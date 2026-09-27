import { prisma } from "@/lib/db";
import { ensureLeadPatient } from "@/lib/services/leads";

/**
 * One-off: gives every existing lead its (silently provisioned) patient
 * record — the same `ensureLeadPatient` new leads get at creation. Links to
 * an existing patient with the same phone instead of duplicating. Safe to
 * re-run: leads that already have a patient are skipped.
 *
 *   npx tsx --env-file=.env scripts/backfill-lead-patients.ts
 */
async function main(): Promise<void> {
  const leads = await prisma.lead.findMany({ where: { patientId: null }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const patientsBefore = await prisma.patient.count();
  for (const lead of leads) {
    await prisma.$transaction((tx) => ensureLeadPatient(tx, lead.id));
  }
  const [remaining, patientsAfter] = await Promise.all([prisma.lead.count({ where: { patientId: null } }), prisma.patient.count()]);
  console.log(`Leads backfilled: ${leads.length}; patients created: ${patientsAfter - patientsBefore}; leads still without a patient: ${remaining}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
