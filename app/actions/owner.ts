"use server";

import { requireAdminUser } from "@/lib/session";
import { getOwnerBoard as getOwnerBoardService, type OwnerBoard } from "@/lib/services/owner";

export interface OwnerBoardDto extends OwnerBoard {
  /** When these numbers were computed (ISO) — shown as "Updated 09:41". */
  generatedAt: string;
}

/** The Traffic Light Board's one read. ADMIN-only, like every report. */
export async function getOwnerBoard(): Promise<OwnerBoardDto> {
  const user = await requireAdminUser();
  const now = new Date();
  const board = await getOwnerBoardService(user.clinicId, now);
  return { ...board, generatedAt: now.toISOString() };
}
