import { z } from "zod";
import { DOCTOR_DECISIONS } from "@/lib/services/doctor";

/* Doctor triage — the agent's "Send to Doctor" and the doctor's verdict. */

export const sendToDoctorSchema = z.object({
  leadId: z.string().min(1),
});

export const recordDoctorDecisionSchema = z.object({
  leadId: z.string().min(1),
  decision: z.enum(DOCTOR_DECISIONS),
  reason: z.string().trim().max(200).optional(),
  note: z.string().trim().max(2000).optional(),
});
