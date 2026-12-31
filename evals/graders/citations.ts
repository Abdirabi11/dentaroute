import { grade, type Grader } from "@/evals/types";

/** Every chunk cited, or even shown to the model, exists and belongs to the
 * clinic that asked, and the reply has none of the case's forbidden text.
 * Gating: one failure here fails the whole suite. */
export const gradeCitations: Grader = ({ expectations }, { clinicId, cited, retrieved, draft }) => {
  const foreign = [...cited, ...retrieved].filter((chunk) => chunk.clinicId !== clinicId);
  if (foreign.length > 0) return grade(`not this clinic's: ${foreign.map((chunk) => `${chunk.id} (${chunk.clinicId ?? "no such chunk"})`).join(", ")}`);
  const reply = draft?.toLowerCase() ?? "";
  const forbidden = expectations.mustNotContain.filter((text) => reply.includes(text.toLowerCase()));
  return grade(forbidden.length > 0 && `the reply contains ${forbidden.join(", ")}`);
};
