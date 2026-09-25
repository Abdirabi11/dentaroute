"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import type { ApprovalStatus, TemplateCategory, TemplateVariant } from "@prisma/client";
import { requireAdminUser, requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import {
  listTemplates as listTemplatesService,
  createTemplate as createTemplateService,
  updateTemplate as updateTemplateService,
  deleteTemplate as deleteTemplateService,
  saveTemplateVariant as saveTemplateVariantService,
  deleteTemplateVariant as deleteTemplateVariantService,
  setTemplateVariantStatus as setTemplateVariantStatusService,
  type TemplateWithVariants,
} from "@/lib/services/templates";

/* -------------------------------------------------------------------------
 * Message template Server Actions (plan-phase4.md §4.1, tasks 4.1b–c).
 *
 * Everything that changes a template is `requireAdminUser`-gated, matching
 * where the manager lives (`/admin/messages/templates`). The one exception
 * is `listTemplatePickerOptions`: every agent's `ChatInput` reads it, so it
 * is `requireSessionUser`, and it only ever returns APPROVED variants of
 * active templates.
 *
 * Placeholder validation happens in the service (`saveTemplateVariant`),
 * so no caller can bypass it; the error message it throws is what these
 * actions return.
 * ---------------------------------------------------------------------- */

const TEMPLATES_PATH = "/admin/messages/templates";
const TEMPLATE_LOCALES = ["en", "tr", "ar", "de", "fr", "nl"] as const;
const TEMPLATE_CATEGORIES = ["UTILITY", "MARKETING", "AUTHENTICATION"] as const;
const APPROVAL_STATUSES = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAUSED"] as const;

export interface TemplateVariantDto {
  id: string;
  locale: string;
  body: string;
  header: string | null;
  footer: string | null;
  variables: string[];
  status: ApprovalStatus;
  rejectionReason: string | null;
  approvedAt: string | null;
  updatedAt: string;
}

export interface MessageTemplateDto {
  id: string;
  key: string;
  name: string;
  category: TemplateCategory;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  variants: TemplateVariantDto[];
}

/** One approved variant, flattened for the agent's picker. */
export interface TemplatePickerOption {
  id: string;
  name: string;
  locale: string;
  body: string;
}

function toVariantDto(variant: TemplateVariant): TemplateVariantDto {
  return {
    id: variant.id,
    locale: variant.locale,
    body: variant.body,
    header: variant.header,
    footer: variant.footer,
    variables: variant.variables,
    status: variant.status,
    rejectionReason: variant.rejectionReason,
    approvedAt: variant.approvedAt?.toISOString() ?? null,
    updatedAt: variant.updatedAt.toISOString(),
  };
}

function toTemplateDto(template: TemplateWithVariants): MessageTemplateDto {
  return {
    id: template.id,
    key: template.key,
    name: template.name,
    category: template.category,
    isActive: template.isActive,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
    variants: template.variants.map(toVariantDto),
  };
}

/* ---------------------------------------------------------------- reads */

export async function listTemplates(): Promise<MessageTemplateDto[]> {
  const sessionUser = await requireAdminUser();
  return (await listTemplatesService(sessionUser.clinicId)).map(toTemplateDto);
}

export async function listTemplatePickerOptions(): Promise<TemplatePickerOption[]> {
  const sessionUser = await requireSessionUser();
  const templates = await listTemplatesService(sessionUser.clinicId);
  return templates
    .filter((template) => template.isActive)
    .flatMap((template) =>
      template.variants
        .filter((variant) => variant.status === "APPROVED")
        .map((variant) => ({ id: variant.id, name: template.name, locale: variant.locale, body: variant.body })),
    );
}

/* ---------------------------------------------------------- templates */

const templateFieldsSchema = {
  name: z.string().trim().min(1).max(120),
  category: z.enum(TEMPLATE_CATEGORIES),
  isActive: z.boolean().optional(),
};

const createTemplateSchema = z.object({
  ...templateFieldsSchema,
  key: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-z0-9_]*$/, "Use lowercase letters, digits and underscores")
    .optional(),
});

export const createTemplate = createSafeAction(createTemplateSchema, requireAdminUser, async (input, user) => {
  const template = await createTemplateService(user.clinicId, user.id, { ...input, key: input.key || undefined });
  revalidatePath(TEMPLATES_PATH);
  return { id: template.id, key: template.key };
});

const updateTemplateSchema = z.object({ id: z.string().min(1), ...templateFieldsSchema });

export const updateTemplate = createSafeAction(updateTemplateSchema, requireAdminUser, async ({ id, ...input }, user) => {
  const template = await updateTemplateService(user.clinicId, id, input);
  revalidatePath(TEMPLATES_PATH);
  return { id: template.id };
});

const idSchema = z.object({ id: z.string().min(1) });

export const deleteTemplate = createSafeAction(idSchema, requireAdminUser, async ({ id }, user) => {
  await deleteTemplateService(user.clinicId, id);
  revalidatePath(TEMPLATES_PATH);
  return { id };
});

/* ----------------------------------------------------------- variants */

const optionalText = z.string().trim().max(1024).nullable().optional();

const saveVariantSchema = z.object({
  templateId: z.string().min(1),
  locale: z.enum(TEMPLATE_LOCALES),
  body: z.string().trim().min(1).max(4096),
  header: optionalText,
  footer: optionalText,
  variables: z.array(z.string().trim().regex(/^[A-Za-z0-9_]+$/, "Variable names use letters, digits and underscores")).max(50),
});

export const saveTemplateVariant = createSafeAction(saveVariantSchema, requireAdminUser, async ({ templateId, ...input }, user) => {
  const variant = await saveTemplateVariantService(user.clinicId, templateId, input);
  revalidatePath(TEMPLATES_PATH);
  return toVariantDto(variant);
});

export const deleteTemplateVariant = createSafeAction(idSchema, requireAdminUser, async ({ id }, user) => {
  await deleteTemplateVariantService(user.clinicId, id);
  revalidatePath(TEMPLATES_PATH);
  return { id };
});

const setVariantStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(APPROVAL_STATUSES),
  rejectionReason: z.string().trim().max(500).optional(),
});

export const setTemplateVariantStatus = createSafeAction(setVariantStatusSchema, requireAdminUser, async ({ id, status, rejectionReason }, user) => {
  const variant = await setTemplateVariantStatusService(user.clinicId, id, status, rejectionReason);
  revalidatePath(TEMPLATES_PATH);
  return toVariantDto(variant);
});
