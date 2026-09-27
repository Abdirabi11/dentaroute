import { z } from "zod";

export const MIN_PASSWORD_LENGTH = 8;

/** Not `z.email()` on `email` — this app validates email format nowhere
 * else either (see the note on `patient.email` in offer-schema.ts), and
 * introducing a stricter rule here than anywhere else in the app is
 * exactly the kind of mismatch that already caused a real bug once. */
export const createUserSchema = z.object({
  name: z.string().trim(),
  email: z.string().trim().min(1, "Email is required"),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
  role: z.enum(["ADMIN", "AGENT"]),
});

export const updateUserPasswordSchema = z.object({
  userId: z.string().min(1),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
});

export const setUserDoctorSchema = z.object({
  userId: z.string().min(1),
  isDoctor: z.boolean(),
});

export const deleteUserSchema = z.object({
  userId: z.string().min(1),
});
