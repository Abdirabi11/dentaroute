/* -------------------------------------------------------------------------
 * Built-in default message templates — the last resort when a clinic has no
 * APPROVED `TemplateVariant` for a key (the router tries the clinic's own
 * templates first; see lib/notify/router.ts). Same rules as those: locale
 * fallback is requested → English → reject, and a missing variable throws
 * rather than sending a half-filled message.
 *
 * Subjects and SMS-bound bodies must stay free of PHI (§4.4 content rules):
 * no procedure names, no treatment details.
 * ---------------------------------------------------------------------- */

interface TemplateVariant {
  subject: string;
  body: string;
}

const TEMPLATES: Record<string, Record<string, TemplateVariant>> = {
  appointment_reminder: {
    en: {
      subject: "Appointment reminder",
      body: "Reminder from {{clinicName}}: you have an appointment on {{appointmentTime}}. Please reply if you need to reschedule.",
    },
    tr: {
      subject: "Randevu hatırlatması",
      body: "{{clinicName}} hatırlatması: {{appointmentTime}} tarihinde randevunuz bulunmaktadır. Değişiklik için lütfen bize yanıt verin.",
    },
  },
};

export interface RenderedMessage {
  subject: string;
  body: string;
}

export function renderTemplate(templateKey: string, locale: string, variables: Record<string, string>): RenderedMessage {
  const variants = Object.hasOwn(TEMPLATES, templateKey) ? TEMPLATES[templateKey] : undefined;
  if (!variants) {
    throw new Error(`Unknown message template "${templateKey}"`);
  }
  // "tr-TR" → "tr"; stored patient languages are BCP-47.
  const language = locale.split("-")[0].toLowerCase();
  const variant = variants[language] ?? variants.en;
  if (!variant) {
    throw new Error(`Template "${templateKey}" has no "${language}" or English variant`);
  }

  return { subject: fillPlaceholders(templateKey, variant.subject, variables), body: fillPlaceholders(templateKey, variant.body, variables) };
}

/** Substitutes `{{token}}`s; a token with no value throws — never sent as
 * a literal `{{token}}` or an empty gap. */
export function fillPlaceholders(templateKey: string, text: string, variables: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
    const value = variables[key];
    if (value === undefined) {
      throw new Error(`Template "${templateKey}" is missing variable "${key}"`);
    }
    return value;
  });
}

export function hasBuiltInTemplate(templateKey: string): boolean {
  return Object.hasOwn(TEMPLATES, templateKey);
}
