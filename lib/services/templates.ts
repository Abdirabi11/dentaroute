import { Prisma, type ApprovalStatus, type MessageTemplate, type TemplateCategory, type TemplateVariant } from "@prisma/client";
import { prisma } from "@/lib/db";
import { findPlaceholderMismatch } from "@/lib/template-placeholders";

/* -------------------------------------------------------------------------
 * Message templates (plan-phase4.md §4.1 / tasks 4.1b–c). A template is one
 * logical message per clinic (`key`); its variants are that message in each
 * locale, each with its own provider approval status.
 *
 * Rules enforced here, not in the UI:
 * - Placeholder validation at save time: a variant's declared `variables`
 *   must be exactly the `{{tokens}}` its header/body/footer use, or it
 *   can't be saved.
 * - Editing an APPROVED variant's text sends it back to DRAFT — the
 *   provider approved the old wording, not the new one.
 * - Locale fallback: requested locale → English → none. Never another
 *   language.
 * ---------------------------------------------------------------------- */

export type TemplateWithVariants = MessageTemplate & { variants: TemplateVariant[] };

/**
 * Throws unless `variables` names exactly the tokens used across the
 * variant's text — no token left undeclared (it would render as a literal
 * `{{x}}` to a patient) and no declared variable left unused (a sign the
 * text and the declaration have drifted apart).
 */
export function validateVariantPlaceholders(parts: { body: string; header?: string | null; footer?: string | null }, variables: string[]): void {
  const mismatch = findPlaceholderMismatch(parts, variables);
  if (!mismatch) return;
  const problems = [
    mismatch.undeclared.length > 0 ? `used but not declared: ${mismatch.undeclared.join(", ")}` : null,
    mismatch.unused.length > 0 ? `declared but not used: ${mismatch.unused.join(", ")}` : null,
    mismatch.duplicates.length > 0 ? `declared twice: ${mismatch.duplicates.join(", ")}` : null,
  ].filter(Boolean);
  throw new Error(`Template placeholders don't match its variables (${problems.join("; ")})`);
}

/** "Appointment reminder (24h)" → "appointment_reminder_24h". */
export function templateKeyFromName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "template"
  );
}

/* ---------------------------------------------------------------- reads */

export function listTemplates(clinicId: string): Promise<TemplateWithVariants[]> {
  return prisma.messageTemplate.findMany({
    where: { clinicId },
    include: { variants: { orderBy: { locale: "asc" } } },
    orderBy: { name: "asc" },
  });
}

/** Two-letter language of a BCP-47 tag ("tr-TR" → "tr"). */
function languageOf(locale: string): string {
  return locale.split("-")[0].toLowerCase();
}

/**
 * The APPROVED variant to send for `key` in `locale`: that language if
 * approved, otherwise English, otherwise `null`. Inactive templates
 * resolve to `null`.
 */
export async function resolveApprovedVariant(
  clinicId: string,
  key: string,
  locale: string,
): Promise<{ template: MessageTemplate; variant: TemplateVariant } | null> {
  const template = await prisma.messageTemplate.findUnique({
    where: { clinicId_key: { clinicId, key } },
    include: { variants: { where: { status: "APPROVED" } } },
  });
  if (!template || !template.isActive) return null;
  const language = languageOf(locale);
  const variant = template.variants.find((v) => v.locale === language) ?? template.variants.find((v) => v.locale === "en");
  return variant ? { template, variant } : null;
}

/* ---------------------------------------------------------- templates */

export interface TemplateInput {
  key?: string;
  name: string;
  category: TemplateCategory;
  isActive?: boolean;
  providerRefs?: Prisma.InputJsonValue | null;
}

export async function createTemplate(clinicId: string, createdById: string, input: TemplateInput): Promise<MessageTemplate> {
  const key = input.key ? templateKeyFromName(input.key) : templateKeyFromName(input.name);
  const existing = await prisma.messageTemplate.findUnique({ where: { clinicId_key: { clinicId, key } }, select: { id: true } });
  if (existing) throw new Error(`A template with the key "${key}" already exists`);
  return prisma.messageTemplate.create({
    data: {
      clinicId,
      createdById,
      key,
      name: input.name,
      category: input.category,
      isActive: input.isActive ?? true,
      providerRefs: input.providerRefs ?? undefined,
    },
  });
}

async function requireTemplate(clinicId: string, templateId: string): Promise<MessageTemplate> {
  const template = await prisma.messageTemplate.findUnique({ where: { id: templateId } });
  if (!template || template.clinicId !== clinicId) throw new Error("Template not found");
  return template;
}

/** `key` is deliberately not editable: automated senders reference it. */
export async function updateTemplate(clinicId: string, templateId: string, input: Omit<TemplateInput, "key">): Promise<MessageTemplate> {
  await requireTemplate(clinicId, templateId);
  return prisma.messageTemplate.update({
    where: { id: templateId },
    data: {
      name: input.name,
      category: input.category,
      isActive: input.isActive,
      providerRefs: input.providerRefs === null ? Prisma.DbNull : (input.providerRefs ?? undefined),
    },
  });
}

export async function deleteTemplate(clinicId: string, templateId: string): Promise<void> {
  await requireTemplate(clinicId, templateId);
  await prisma.messageTemplate.delete({ where: { id: templateId } });
}

/* ----------------------------------------------------------- variants */

export interface VariantInput {
  locale: string;
  body: string;
  header?: string | null;
  footer?: string | null;
  variables: string[];
}

/**
 * Creates or replaces the variant for `input.locale`. Validates placeholders
 * first — a mismatched variant is never written. Changed wording on an
 * APPROVED/PENDING variant resets it to DRAFT.
 */
export async function saveTemplateVariant(clinicId: string, templateId: string, input: VariantInput): Promise<TemplateVariant> {
  await requireTemplate(clinicId, templateId);
  validateVariantPlaceholders(input, input.variables);

  const locale = languageOf(input.locale);
  // Blank header/footer are stored as null, not "".
  const content = { body: input.body, header: input.header || null, footer: input.footer || null, variables: input.variables };
  const existing = await prisma.templateVariant.findUnique({ where: { templateId_locale: { templateId, locale } } });

  if (!existing) {
    return prisma.templateVariant.create({ data: { templateId, locale, ...content } });
  }
  const textChanged =
    existing.body !== content.body ||
    existing.header !== content.header ||
    existing.footer !== content.footer ||
    existing.variables.join("\u0000") !== content.variables.join("\u0000");
  return prisma.templateVariant.update({
    where: { id: existing.id },
    data: textChanged ? { ...content, status: "DRAFT", approvedAt: null, rejectionReason: null } : content,
  });
}

async function requireVariant(clinicId: string, variantId: string): Promise<TemplateVariant> {
  const variant = await prisma.templateVariant.findUnique({ where: { id: variantId }, include: { template: { select: { clinicId: true } } } });
  if (!variant || variant.template.clinicId !== clinicId) throw new Error("Template variant not found");
  return variant;
}

export async function deleteTemplateVariant(clinicId: string, variantId: string): Promise<void> {
  await requireVariant(clinicId, variantId);
  await prisma.templateVariant.delete({ where: { id: variantId } });
}

/**
 * Records the provider's approval decision. There's no automatic sync with
 * the provider yet, so an admin mirrors it here; `rejectionReason` is only
 * kept for REJECTED.
 */
export async function setTemplateVariantStatus(
  clinicId: string,
  variantId: string,
  status: ApprovalStatus,
  rejectionReason?: string | null,
): Promise<TemplateVariant> {
  await requireVariant(clinicId, variantId);
  return prisma.templateVariant.update({
    where: { id: variantId },
    data: {
      status,
      approvedAt: status === "APPROVED" ? new Date() : null,
      rejectionReason: status === "REJECTED" ? (rejectionReason ?? null) : null,
    },
  });
}
