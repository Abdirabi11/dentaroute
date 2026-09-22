import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.2 — WhatsApp Template Management. Clinic-scoped CRUD for the
 * pre-approved reply text an agent can drop into `ChatInput`
 * (components/messages/ChatInput.tsx). Unlike the /definitions models
 * (Tag, Hotel, ...), a template has no sortOrder/isActive lifecycle — it's
 * either there or it's been deleted, so this is plain CRUD, not the
 * archive/reorder shape lib/services/definitions.ts uses.
 * ---------------------------------------------------------------------- */

export interface MessageTemplateRow {
  id: string;
  name: string;
  body: string;
  locale: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Every UI surface that reads templates (the admin table, `ChatInput`'s
 * picker) wants the same clinic-scoped, alphabetical-by-name list — no
 * caller needs a paginated or filtered subset today. */
export async function listTemplates(clinicId: string): Promise<MessageTemplateRow[]> {
  return prisma.messageTemplate.findMany({
    where: { clinicId },
    orderBy: { name: "asc" },
  });
}

export interface CreateTemplateInput {
  name: string;
  body: string;
  locale: string;
}

export async function createTemplate(clinicId: string, input: CreateTemplateInput): Promise<MessageTemplateRow> {
  return prisma.messageTemplate.create({
    data: { clinicId, name: input.name, body: input.body, locale: input.locale },
  });
}

export interface UpdateTemplateInput {
  name: string;
  body: string;
  locale: string;
}

/** Scoped by `clinicId` in the `where`, not just `id` — the same
 * belt-and-braces convention every other clinic-owned update/delete in
 * this app uses (e.g. lib/services/definitions.ts), so a template id
 * guessed or leaked from another clinic can never be written through. */
export async function updateTemplate(clinicId: string, id: string, input: UpdateTemplateInput): Promise<MessageTemplateRow> {
  const { count } = await prisma.messageTemplate.updateMany({
    where: { id, clinicId },
    data: { name: input.name, body: input.body, locale: input.locale },
  });
  if (count === 0) throw new Error("Template not found");
  return prisma.messageTemplate.findUniqueOrThrow({ where: { id } });
}

export async function deleteTemplate(clinicId: string, id: string): Promise<void> {
  const { count } = await prisma.messageTemplate.deleteMany({ where: { id, clinicId } });
  if (count === 0) throw new Error("Template not found");
}
