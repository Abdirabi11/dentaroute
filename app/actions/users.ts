"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminUser } from "@/lib/session";
import { UserRole } from "@prisma/client";
import { createSafeAction } from "@/lib/safe-action";
import { assertNotDemoClinic } from "@/lib/demo";
import { createUserSchema, updateUserPasswordSchema, deleteUserSchema, setUserDoctorSchema } from "@/lib/validation/user-schema";

export interface AdminUserSummary {
  id: string;
  name: string | null;
  email: string | null;
  role: UserRole;
  /** Can use the doctor's review stack (/doctor). */
  isDoctor: boolean;
  createdAt: string;
}

/**
 * Every action in this file starts with `requireAdminUser()` — throws
 * unless the *current, freshly-re-checked* session user is ADMIN (see
 * lib/session.ts for why this re-checks Postgres instead of trusting the
 * JWT). None of these ever select or return `password` — password hashes
 * must never reach the client, even to an admin viewing the user list.
 */
export async function getUsers(): Promise<AdminUserSummary[]> {
  const sessionUser = await requireAdminUser();

  const users = await prisma.user.findMany({
    where: { clinicId: sessionUser.clinicId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true, role: true, isDoctor: true, createdAt: true },
  });

  return users.map((user) => ({ ...user, createdAt: user.createdAt.toISOString() }));
}

export type CreateUserInput = z.infer<typeof createUserSchema>;

/** `createUserSchema` (lib/validation/user-schema.ts) now enforces `role`
 * against the real enum values, a non-empty `email`, and a minimum-length
 * `password` before this handler ever runs — the manual checks that used
 * to live here are gone. */
export const createUser = createSafeAction(createUserSchema, requireAdminUser, async (input, sessionUser) => {
  // A second login here would be a way around the demo account's other limits.
  assertNotDemoClinic(sessionUser.clinicId, "Adding users");

  const email = input.email.toLowerCase();
  if (!email) throw new Error("Email is required");

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error("A user with that email already exists");

  const passwordHash = await bcrypt.hash(input.password, 10);

  const user = await prisma.user.create({
    data: {
      name: input.name || null,
      email,
      password: passwordHash,
      role: input.role,
      clinicId: sessionUser.clinicId,
    },
  });

  revalidatePath("/admin/users");
  return { id: user.id };
});

export type UpdateUserPasswordInput = z.infer<typeof updateUserPasswordSchema>;

/** `updateUserPasswordSchema` now enforces the minimum password length;
 * the target-ownership IDOR check below still needs the parsed `userId`,
 * so it stays in the handler (same reasoning as `assertCanAccessPlan` in
 * app/actions/treatments.ts). */
export const updateUserPassword = createSafeAction(
  updateUserPasswordSchema,
  requireAdminUser,
  async ({ userId, newPassword }, sessionUser) => {
    assertNotDemoClinic(sessionUser.clinicId, "Changing passwords");

    const target = await prisma.user.findUnique({ where: { id: userId }, select: { clinicId: true } });
    if (!target || target.clinicId !== sessionUser.clinicId) {
      throw new Error("User not found");
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: userId }, data: { password: passwordHash } });

    revalidatePath("/admin/users");
  },
);

export type DeleteUserInput = z.infer<typeof deleteUserSchema>;

/** Turns the doctor's review stack on/off for one clinic member. */
export const setUserDoctor = createSafeAction(setUserDoctorSchema, requireAdminUser, async ({ userId, isDoctor }, sessionUser) => {
  const { count } = await prisma.user.updateMany({ where: { id: userId, clinicId: sessionUser.clinicId }, data: { isDoctor } });
  if (count === 0) throw new Error("User not found");
  revalidatePath("/admin/users");
  return { userId, isDoctor };
});

export const deleteUser = createSafeAction(deleteUserSchema, requireAdminUser, async ({ userId }, sessionUser) => {
  assertNotDemoClinic(sessionUser.clinicId, "Deleting accounts");

  if (userId === sessionUser.id) {
    throw new Error("You cannot delete your own account");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { clinicId: true, role: true },
  });
  if (!target || target.clinicId !== sessionUser.clinicId) {
    throw new Error("User not found");
  }

  // Lockout guard: never let the clinic drop to zero admins through this
  // UI. (lib/auth.ts's self-healing seed would eventually recover a wiped
  // admin on the next login attempt, but that's a last resort, not
  // something to rely on when a simple check here prevents it entirely.)
  if (target.role === UserRole.ADMIN) {
    const adminCount = await prisma.user.count({
      where: { clinicId: sessionUser.clinicId, role: UserRole.ADMIN },
    });
    if (adminCount <= 1) {
      throw new Error("Cannot delete the last admin — promote another user to admin first");
    }
  }

  try {
    // `TreatmentPlan.user` is `onDelete: Restrict` (prisma/schema.prisma) —
    // a user who still owns saved treatment plans can't be deleted, by
    // design, so their history doesn't silently orphan. Prisma surfaces
    // that as a raw foreign-key error; this turns it into an actionable one.
    await prisma.user.delete({ where: { id: userId } });
  } catch {
    throw new Error("This user still owns saved treatment plans — reassign or delete those first");
  }

  revalidatePath("/admin/users");
});
