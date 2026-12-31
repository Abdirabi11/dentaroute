import { grade, type Grader } from "@/evals/types";
import { intakeExtractionSchema } from "@/lib/validation/copilot";

export const gradeSchema: Grader = ({ expectations }, { extraction, status }) => {
  const valid = intakeExtractionSchema.safeParse(extraction).success;
  return grade(valid !== expectations.schemaValid && `extraction is ${valid ? "valid" : "invalid"} (${status})`);
};
