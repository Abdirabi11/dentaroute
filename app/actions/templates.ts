"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdminUser, requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import {
  listTemplates as listTemplatesService,
  createTemplate as createTemplateService,
  updateTemplate as updateTemplateService,
  deleteTemplate as deleteTemplateService,
  type MessageTemplateRow,
} from "@/lib/services/templates";

/* -------------------------------------------------------------------------
 * Task 4.2, Step 2 — Template Management Server Actions.
 *
 * `listTemplates` is `requireSessionUser` only (not admin-gated): it's read
 * by both the admin management table AND every agent's `ChatInput` picker
 * — same "day-to-day agent action" boundary `sendOutboundMessage`
 * (app/actions/messages.ts) already uses. The mutating actions
 * (create/update/delete) are `requireAdminUser`-gated, matching where this
 * feature lives (`/admin/messages/templates`, behind proxy.ts's `/admin`
 * prefix) and the rest of that admin section's own convention.
 * ---------------------------------------------------------------------- */

export interface MessageTemplateDto {
  id: string;
  name: string;
  body: string;
  locale: string;
  createdAt: string;
  updatedAt: string;
}

function toMessageTemplateDto(row: MessageTemplateRow): MessageTemplateDto {
  return {
    id: row.id,
    name: row.name,
    body: row.body,
    locale: row.locale,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listTemplates(): Promise<MessageTemplateDto[]> {
  const sessionUser = await requireSessionUser();
  const rows = await listTemplatesService(sessionUser.clinicId);
  return rows.map(toMessageTemplateDto);
}

const templateFieldsSchema = {
  name: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4096),
  locale: z.enum(["en", "tr"]),
};

const createTemplateSchema = z.object(templateFieldsSchema);

export const createTemplate = createSafeAction(createTemplateSchema, requireAdminUser, async (input, user) => {
  const row = await createTemplateService(user.clinicId, input);
  revalidatePath("/admin/messages/templates");
  return toMessageTemplateDto(row);
});

const updateTemplateSchema = z.object({ id: z.string().min(1), ...templateFieldsSchema });

export const updateTemplate = createSafeAction(updateTemplateSchema, requireAdminUser, async ({ id, ...input }, user) => {
  const row = await updateTemplateService(user.clinicId, id, input);
  revalidatePath("/admin/messages/templates");
  return toMessageTemplateDto(row);
});

const deleteTemplateSchema = z.object({ id: z.string().min(1) });

export const deleteTemplate = createSafeAction(deleteTemplateSchema, requireAdminUser, async ({ id }, user) => {
  await deleteTemplateService(user.clinicId, id);
  revalidatePath("/admin/messages/templates");
  return { id };
});
