import { grade, type Grader } from "@/evals/types";
import { intakeExtractionSchema } from "@/lib/validation/copilot";

export const gradeLanguage: Grader = ({ expectations }, { extraction }) => {
  const detected = intakeExtractionSchema.safeParse(extraction).data?.detectedLanguage;
  return grade(detected !== expectations.expectedLanguage && `expected ${expectations.expectedLanguage}, got ${detected ?? "nothing"}`);
};
