/* -------------------------------------------------------------------------
 * Interim in-code message templates, until the `MessageTemplate`/
 * `TemplateVariant` tables (plan-phase4.md §4.1) exist. Follows the same
 * rules those will: locale fallback is requested → English → reject, and a
 * missing variable throws rather than sending a half-filled message.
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
  const variants = TEMPLATES[templateKey];
  if (!variants) {
    throw new Error(`Unknown message template "${templateKey}"`);
  }
  // "tr-TR" → "tr"; stored patient languages are BCP-47.
  const language = locale.split("-")[0].toLowerCase();
  const variant = variants[language] ?? variants.en;
  if (!variant) {
    throw new Error(`Template "${templateKey}" has no "${language}" or English variant`);
  }

  const fill = (text: string) =>
    text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const value = variables[key];
      if (value === undefined) {
        throw new Error(`Template "${templateKey}" is missing variable "${key}"`);
      }
      return value;
    });

  return { subject: fill(variant.subject), body: fill(variant.body) };
}
