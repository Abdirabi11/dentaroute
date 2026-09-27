import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { UserRole } from "@prisma/client";

export interface SessionUser {
  id: string;
  role: UserRole;
  clinicId: string;
  /** Task 9 (lib/services/leads.ts's `listLeads`): whether this user can
   * see every clinic member's leads, not just their own assigned ones.
   * Fetched fresh alongside role/clinicId for the same reason those are —
   * see this function's own note below. */
  viewAllLeads: boolean;
  /** Can open the doctor's review stack and record triage decisions. */
  isDoctor: boolean;
}

/**
 * Every Server Action that touches clinic-scoped data (app/actions/
 * treatments.ts, app/actions/users.ts) calls this first. Throws rather than
 * returning null/undefined, so a caller can't accidentally skip the check —
 * an action either gets a valid, clinic-attached user or the request fails
 * loudly before touching any data.
 *
 * Deliberately re-reads `role` from Postgres instead of trusting
 * `session.user.role` from the JWT: the session cookie can be cached for up
 * to `maxAge` (3600s, lib/auth.ts) before it's re-issued, so trusting the
 * token alone would let a just-demoted admin (or a just-deleted user) keep
 * admin-level access for up to an hour. `clinicId` isn't on the session at
 * all (only id/role are, per this task's spec), so this lookup is required
 * either way — re-checking role at the same time costs nothing extra and
 * closes that window.
 */
export async function requireSessionUser(): Promise<SessionUser> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    throw new Error("Not authenticated");
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true, clinicId: true, viewAllLeads: true, isDoctor: true },
  });
  if (!user) {
    throw new Error("Not authenticated");
  }
  if (!user.clinicId) {
    throw new Error("Your account isn't assigned to a clinic yet");
  }

  return { id: user.id, role: user.role, clinicId: user.clinicId, viewAllLeads: user.viewAllLeads, isDoctor: user.isDoctor };
}

/** The doctor's review stack: doctors, plus clinic admins (the head doctor
 * is usually both; a non-doctor owner can still look over the queue). */
export async function requireDoctorUser(): Promise<SessionUser> {
  const user = await requireSessionUser();
  if (!user.isDoctor && user.role !== UserRole.ADMIN) {
    throw new Error("Forbidden: doctor access required");
  }
  return user;
}

/** Admin-only Server Actions (app/actions/users.ts) call this instead. */
export async function requireAdminUser(): Promise<SessionUser> {
  const user = await requireSessionUser();
  if (user.role !== UserRole.ADMIN) {
    throw new Error("Forbidden: admin access required");
  }
  return user;
}
