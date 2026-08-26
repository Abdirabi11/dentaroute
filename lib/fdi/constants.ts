/**
 * Strict FDI (ISO 3950) two-digit tooth notation.
 * Quadrant 1: upper right (11-18)   Quadrant 2: upper left (21-28)
 * Quadrant 3: lower left  (31-38)   Quadrant 4: lower right (41-48)
 * Position 1 (central incisor) sits nearest the midline; position 8
 * (third molar) sits furthest back.
 */
export type FdiQuadrant = 1 | 2 | 3 | 4;

export type FdiToothClass =
  | "central-incisor"
  | "lateral-incisor"
  | "canine"
  | "first-premolar"
  | "second-premolar"
  | "first-molar"
  | "second-molar"
  | "third-molar";

const TOOTH_CLASS_BY_POSITION: Record<number, FdiToothClass> = {
  1: "central-incisor",
  2: "lateral-incisor",
  3: "canine",
  4: "first-premolar",
  5: "second-premolar",
  6: "first-molar",
  7: "second-molar",
  8: "third-molar",
};

export const FDI_QUADRANTS: FdiQuadrant[] = [1, 2, 3, 4];

export function isValidFdiNumber(fdi: number): boolean {
  const quadrant = Math.floor(fdi / 10);
  const position = fdi % 10;
  return (
    Number.isInteger(fdi) &&
    FDI_QUADRANTS.includes(quadrant as FdiQuadrant) &&
    position >= 1 &&
    position <= 8
  );
}

export function getQuadrant(fdi: number): FdiQuadrant {
  return Math.floor(fdi / 10) as FdiQuadrant;
}

export function getPositionInQuadrant(fdi: number): number {
  return fdi % 10;
}

export function getToothClass(fdi: number): FdiToothClass {
  return TOOTH_CLASS_BY_POSITION[getPositionInQuadrant(fdi)];
}

export function isUpperArch(fdi: number): boolean {
  const q = getQuadrant(fdi);
  return q === 1 || q === 2;
}

/** Full permanent adult dentition, 32 teeth, in strict FDI notation. */
export const ALL_FDI_TEETH: number[] = FDI_QUADRANTS.flatMap((quadrant) =>
  Array.from({ length: 8 }, (_, i) => quadrant * 10 + (i + 1)),
);

/** Anatomical grouping used to pick crown/root shapes — coarser than FdiToothClass. */
export type ToothAnatomicalType = "incisor" | "canine" | "premolar" | "molar";

const ANATOMICAL_TYPE_BY_CLASS: Record<FdiToothClass, ToothAnatomicalType> = {
  "central-incisor": "incisor",
  "lateral-incisor": "incisor",
  canine: "canine",
  "first-premolar": "premolar",
  "second-premolar": "premolar",
  "first-molar": "molar",
  "second-molar": "molar",
  "third-molar": "molar",
};

export function getAnatomicalType(fdi: number): ToothAnatomicalType {
  return ANATOMICAL_TYPE_BY_CLASS[getToothClass(fdi)];
}

const quadrantRow = (quadrant: FdiQuadrant, positions: number[]): number[] =>
  positions.map((p) => quadrant * 10 + p);

/** Left-to-right display order, as a clinician sees the patient (upper arch). */
export const UPPER_ROW: number[] = [
  ...quadrantRow(1, [8, 7, 6, 5, 4, 3, 2, 1]),
  ...quadrantRow(2, [1, 2, 3, 4, 5, 6, 7, 8]),
];

/** Left-to-right display order, as a clinician sees the patient (lower arch). */
export const LOWER_ROW: number[] = [
  ...quadrantRow(4, [8, 7, 6, 5, 4, 3, 2, 1]),
  ...quadrantRow(3, [1, 2, 3, 4, 5, 6, 7, 8]),
];
