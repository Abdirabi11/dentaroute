"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser, requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { createCatalogItemSchema } from "@/lib/validation/catalog-schema";

export interface CatalogItemSummary {
  id: string;
  name: string;
  priceMinor: number;
  currency: string;
  visualType: string;
  createdAt: string;
}

/**
 * SEC-06 rollout note: `CatalogItem.clinicId` (prisma/schema.prisma) is
 * new and nullable — every row created before this migration has
 * `clinicId: null`. `db push` can't backfill it with a real value (there's
 * no single correct default the way `currency` has one), so this app was
 * shipped with exactly one clinic, and the rows that predate this column
 * were backfilled to that clinic's id as a one-time data fix run alongside
 * the migration — otherwise every already-created catalog item would have
 * silently vanished from `getCatalogItems()` the moment this scoping
 * shipped, which is a worse outcome than the schema gap this closes.
 *
 * `requireSessionUser()` still gates reads (any signed-in clinic member
 * can browse the price list) — the same clinic-scoping-not-role-gating
 * split as app/actions/treatments.ts's `getTreatmentPlans`. Writes are
 * admin-only (`requireAdminUser()`, below): an AGENT could previously add
 * or edit official prices that auto-fill into offers with no approval
 * step — the same role split app/actions/users.ts already uses for its
 * own admin-only actions.
 */
export async function getCatalogItems(): Promise<CatalogItemSummary[]> {
  const sessionUser = await requireSessionUser();

  const items = await prisma.catalogItem.findMany({
    where: { clinicId: sessionUser.clinicId },
    orderBy: { name: "asc" },
  });

  return items.map((item) => ({
    id: item.id,
    name: item.name,
    priceMinor: item.priceMinor,
    currency: item.currency,
    visualType: item.visualType,
    createdAt: item.createdAt.toISOString(),
  }));
}

export type CreateCatalogItemInput = z.infer<typeof createCatalogItemSchema>;

/** `createCatalogItemSchema` (lib/validation/catalog-schema.ts) now enforces
 * a non-empty trimmed `name`, a non-negative integer `priceMinor`, and a
 * real `visualType` before this handler ever runs — the manual checks that
 * used to live here are gone, not just moved. */
export const createCatalogItem = createSafeAction(
  createCatalogItemSchema,
  requireAdminUser,
  async (data, sessionUser) => {
    const item = await prisma.catalogItem.create({
      data: {
        name: data.name,
        priceMinor: data.priceMinor,
        currency: data.currency?.trim() || "GBP",
        visualType: data.visualType,
        clinicId: sessionUser.clinicId,
      },
    });

    revalidatePath("/treatments");
    return { id: item.id };
  },
);
