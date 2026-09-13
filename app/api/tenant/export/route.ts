import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdminUser } from "@/lib/session";
import { logAuditEvent } from "@/lib/audit";
import { getPresignedDownloadUrl, uploadExportToS3 } from "@/lib/s3";

/**
 * SEC: admin-only, clinic-scoped data export, uploaded to S3 behind a
 * short-lived pre-signed URL rather than streamed inline. `requireAdminUser()`
 * (lib/session.ts) re-verifies role
 * against Postgres rather than trusting the JWT session claim, and is also
 * the only source of `clinicId` — this app's tenancy unit is `Clinic`
 * (prisma/schema.prisma), never attached to the session/JWT itself.
 */
export async function POST() {
  let sessionUser;
  try {
    sessionUser = await requireAdminUser();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unauthorized";
    // "Not authenticated" (no/invalid session) vs. a logged-in non-admin
    // being turned away — the two `requireAdminUser()` failure modes.
    const status = message === "Not authenticated" ? 401 : 403;
    return new NextResponse(message, { status });
  }

  const clinic = await prisma.clinic.findUnique({
    where: { id: sessionUser.clinicId },
    include: {
      // SEC-07: excludes soft-deleted rows, same convention every other
      // read path in this app follows (e.g. app/actions/treatments.ts).
      patients: {
        where: { deletedAt: null },
        include: {
          treatmentPlans: {
            where: { deletedAt: null },
            include: {
              visits: { include: { procedures: true } },
              planTeeth: { include: { procedures: true } },
            },
          },
        },
      },
      // `password` (a bcrypt hash, but still never meant to leave the
      // server) is deliberately left off this `select` — every other
      // field is safe to include in the export.
      users: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });

  if (!clinic) {
    return new NextResponse("Clinic not found", { status: 404 });
  }

  const fileName = `${clinic.slug}-data-export-${new Date().toISOString().slice(0, 10)}.json`;
  const body = Buffer.from(JSON.stringify(clinic, null, 2), "utf-8");

  let downloadUrl: string;
  try {
    const key = await uploadExportToS3({ clinicId: clinic.id, fileName, body });
    downloadUrl = await getPresignedDownloadUrl(key, fileName);
  } catch (err) {
    console.error("Failed to upload clinic data export to S3", err);
    return new NextResponse("Failed to generate export", { status: 502 });
  }

  await logAuditEvent({
    userId: sessionUser.id,
    clinicId: sessionUser.clinicId,
    action: "EXPORT_DATA",
    entityType: "CLINIC",
    entityId: clinic.id,
    details: { patientCount: clinic.patients.length, userCount: clinic.users.length, destination: "s3" },
  });

  return NextResponse.json({ url: downloadUrl, fileName });
}
