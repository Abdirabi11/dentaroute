"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { getMoneyOnTable as getMoneyOnTableService, rescueNeglectedLeads, type MoneyOnTable } from "@/lib/services/rescue";

/* -------------------------------------------------------------------------
 * "Money on the table" on the owner's board. ADMIN-only, like the board.
 * Rules: lib/services/rescue.ts.
 * ---------------------------------------------------------------------- */

export type MoneyOnTableDto = MoneyOnTable;

export async function getMoneyOnTable(): Promise<MoneyOnTableDto> {
  const user = await requireAdminUser();
  return getMoneyOnTableService(user.clinicId);
}

/** Moves every neglected high-value lead to the top agent. */
export const rescueRottingLeads = createSafeAction(z.object({}), requireAdminUser, async (_input, user) => {
  const t = await getTranslations("Owner.rescue");
  const result = await rescueNeglectedLeads(user.clinicId, user.id, {
    activityBody: (rescuer) => t("activityBody", { rescuer }),
    taskTitle: (count) => t("taskTitle", { count }),
  });
  revalidatePath("/owner");
  revalidatePath("/leads");
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  return { moved: result.moved, rescuerName: result.rescuer.name };
});
