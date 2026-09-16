"use server";

import { revalidatePath } from "next/cache";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { archiveDefinitionSchema, createBankAccountSchema, updateBankAccountSchema } from "@/lib/validation/crm";
import {
  archiveBankAccount as archiveBankAccountService,
  createBankAccount as createBankAccountService,
  getActiveBankAccounts,
  updateBankAccount as updateBankAccountService,
} from "@/lib/services/bank-accounts";

/** ADMIN-only — same defense-in-depth pattern as app/actions/apikeys.ts and
 * app/actions/definitions.ts's Service/Doctor/Hospital reads. `BankAccount`
 * has no Date columns (prisma/schema.prisma), so unlike ApiKeyRow there's
 * no ISO-string conversion needed here — the raw Prisma rows are already
 * plain, serializable data. */
export async function getBankAccounts() {
  const sessionUser = await requireAdminUser();
  return getActiveBankAccounts(sessionUser.clinicId);
}

export const createBankAccount = createSafeAction(createBankAccountSchema, requireAdminUser, async (input, user) => {
  const bankAccount = await createBankAccountService(user.clinicId, input);
  revalidatePath("/definitions/bank-accounts");
  return { id: bankAccount.id };
});

export const updateBankAccount = createSafeAction(updateBankAccountSchema, requireAdminUser, async (input, user) => {
  const bankAccount = await updateBankAccountService(user.clinicId, input);
  revalidatePath("/definitions/bank-accounts");
  return { id: bankAccount.id };
});

export const archiveBankAccount = createSafeAction(archiveDefinitionSchema, requireAdminUser, async ({ id }, user) => {
  const bankAccount = await archiveBankAccountService(user.clinicId, id);
  revalidatePath("/definitions/bank-accounts");
  return { id: bankAccount.id };
});
