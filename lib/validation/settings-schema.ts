import { z } from "zod";

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** `ClinicSettingsForm.tsx` always sends plain strings (its inputs are
 * uncontrolled-to-`useState`, never `undefined`) — `brandColor`/`logoUrl`
 * arrive as `""` when cleared, not omitted. The schema validates format
 * only when non-empty; converting `""` to `null` for storage stays a
 * handler-level concern (`updateClinicSettings`, app/actions/settings.ts),
 * not something the schema itself needs to encode. */
export const updateClinicSettingsSchema = z.object({
  name: z.string().trim().min(1, "Clinic name is required"),
  agentName: z.string().trim().min(1, "Agent name / role label is required"),
  doctorName: z.string().trim(),
  brandColor: z.string().trim().refine((value) => value === "" || HEX_COLOR_PATTERN.test(value), {
    message: "Brand color must be a 6-digit hex value, e.g. #0B1F3A",
  }),
  logoUrl: z.string().trim().refine(
    (value) => {
      if (value === "") return true;
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Logo URL must be a valid URL" },
  ),
});
