import { grade, type Grader } from "@/evals/types";
import { intakeExtractionSchema } from "@/lib/validation/copilot";

export const gradeXray: Grader = ({ expectations }, { extraction }) => {
  const missing = intakeExtractionSchema.safeParse(extraction).data?.missingMedia.includes("PANORAMIC");
  return grade(missing !== expectations.expectedXrayFlag && `X-ray missing: expected ${expectations.expectedXrayFlag}, got ${missing ?? "nothing"}`);
};
