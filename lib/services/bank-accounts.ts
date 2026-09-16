import type { z } from "zod";
import type { BankAccount } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { createBankAccountSchema, updateBankAccountSchema } from "@/lib/validation/crm";

type CreateBankAccountInput = z.infer<typeof createBankAccountSchema>;
type UpdateBankAccountInput = z.infer<typeof updateBankAccountSchema>;

export function getActiveBankAccounts(clinicId: string): Promise<BankAccount[]> {
  return prisma.bankAccount.findMany({ where: { clinicId, isActive: true }, orderBy: { label: "asc" } });
}

export function createBankAccount(clinicId: string, input: CreateBankAccountInput): Promise<BankAccount> {
  return prisma.bankAccount.create({
    data: {
      clinicId,
      label: input.label,
      bankName: input.bankName,
      accountHolder: input.accountHolder,
      iban: input.iban,
      swift: input.swift,
      currency: input.currency,
    },
  });
}

export async function updateBankAccount(clinicId: string, input: UpdateBankAccountInput): Promise<BankAccount> {
  const { id, ...rest } = input;
  const existing = await prisma.bankAccount.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Bank account not found");
  return prisma.bankAccount.update({ where: { id }, data: rest });
}

/** Blocked while any (non-soft-deleted) TreatmentPlan still names this bank
 * account — same convention `lib/services/definitions.ts`'s `archiveDoctor`/
 * `archiveHospital` already use for the same `TreatmentPlan` relation shape. */
export async function archiveBankAccount(clinicId: string, id: string): Promise<BankAccount> {
  const existing = await prisma.bankAccount.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Bank account not found");

  const planCount = await prisma.treatmentPlan.count({ where: { clinicId, bankAccountId: id, deletedAt: null } });
  if (planCount > 0) throw new Error("Cannot archive a bank account that is still linked to treatment plans");

  return prisma.bankAccount.update({ where: { id }, data: { isActive: false } });
}
