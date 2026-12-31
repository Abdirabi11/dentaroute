/** Scales to unit length. Returns null for a vector with no usable direction
 * (all zeros, or a non-finite value). */
export function l2Normalize(values: number[]): number[] | null {
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || norm === 0) return null;
  return values.map((value) => value / norm);
}

/** pgvector's text form, "[0.1,0.2,...]". Bind it as a parameter and cast
 * with `::vector`. */
export function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}
