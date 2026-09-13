/**
 * Pure anatomical geometry for the FDI dental chart.
 *
 * No React import of any kind lives in this file. It emits only numbers and
 * SVG path `d` strings, so the exact same drawing can be rendered by a web
 * `<path>` element and a `@react-pdf/renderer` `<Path>` element — the chart
 * on screen and the chart in the exported PDF can never drift apart.
 *
 * Each tooth is its own small drawing in a 40x100 box (apex up, incisal/
 * occlusal edge down — "maxillary orientation"). The mandibular arch reuses
 * the identical paths, flipped vertically via `getToothTransform`, so a
 * cusp shape is only ever authored once per tooth class.
 */
import { getPositionInQuadrant, type ToothAnatomicalType } from "./constants";

export interface ToothShape {
  crown: string;
  roots: string[];
  canals: string[];
}

const INCISOR: ToothShape = {
  crown: "M8,52 L32,52 C33,68 32,84 28,92 C25,96 15,96 12,92 C8,84 7,68 8,52 Z",
  roots: ["M11,52 C10,40 12,20 16,10 C18,6 22,6 24,10 C28,20 30,40 29,52 Z"],
  canals: ["M20,88 C20,70 20,58 20,52 C20,36 20,22 20,13"],
};

const CANINE: ToothShape = {
  crown: "M9,52 L31,52 C32,70 30,84 24,94 L20,98 L16,94 C10,84 8,70 9,52 Z",
  roots: ["M12,52 C10,38 12,16 16,7 C18,3 22,3 24,7 C28,16 30,38 28,52 Z"],
  canals: ["M20,92 C20,72 20,60 20,52 C20,34 20,18 20,10"],
};

const PREMOLAR: ToothShape = {
  crown: "M7,52 L33,52 C34,68 33,80 28,88 C25,92 22,86 20,86 C18,86 15,92 12,88 C7,80 6,68 7,52 Z",
  roots: ["M12,52 C11,38 13,18 17,10 C19,6 21,6 23,10 C27,18 29,38 28,52 Z"],
  canals: ["M20,84 C20,70 20,58 20,52 C20,36 20,20 20,13"],
};

const MOLAR: ToothShape = {
  crown:
    "M4,52 L36,52 C37,66 36,78 32,86 C29,90 27,84 24,84 C22,84 21,88 20,88 C19,88 18,84 16,84 C13,84 11,90 8,86 C4,78 3,66 4,52 Z",
  roots: [
    "M7,52 C5,40 5,22 9,12 C10,8 13,9 14,14 C16,26 15,42 16,52 Z",
    "M17,52 C16,40 17,20 20,10 C21,7 23,8 23,13 C24,28 23,42 23,52 Z",
    "M25,52 C25,42 26,26 29,14 C30,9 33,8 34,12 C37,22 36,40 34,52 Z",
  ],
  canals: [
    "M11,80 C11,66 10,58 11,52 C12,40 11,26 11,14",
    "M20,82 C20,66 20,58 20,52 C21,38 21,24 21,12",
    "M29,80 C29,66 30,58 29,52 C30,40 31,26 31,14",
  ],
};

/** Third molars — same crown, only the mesial and distal roots (no mid root). */
const MOLAR3: ToothShape = {
  crown: MOLAR.crown,
  roots: [MOLAR.roots[0], MOLAR.roots[2]],
  canals: [MOLAR.canals[0], MOLAR.canals[2]],
};

const SHAPE_BY_TYPE: Record<ToothAnatomicalType, ToothShape> = {
  incisor: INCISOR,
  canine: CANINE,
  premolar: PREMOLAR,
  molar: MOLAR,
};

/** Ghost outline drawn in place of a missing tooth's anatomy. */
export const GHOST_PATH =
  "M10,52 C10,30 12,14 20,9 C28,14 30,30 30,52 C31,72 28,92 20,96 C12,92 9,72 10,52 Z";

/**
 * Implant fixture, drawn instead of the natural root(s). Hardcoded to exact
 * approved coordinates (classic 2D dental-chart reference) — a tapered
 * screw body with a blunt tip, straight-sided at the platform (y52) up to
 * y16 before tapering to the point at y12.
 */
export const SCREW_PATH = "M13,52 L27,52 L23,16 C22,12 18,12 17,16 Z";

/**
 * Abutment neck — the flared connector piece between the fixture and the
 * crown. Hardcoded to exact approved coordinates.
 */
export const ABUTMENT_PATH = "M16,52 L17,60 L23,60 L24,52 Z";

/**
 * Caries lesion mark — drawn over the crown when a tooth is charted as
 * decayed. Two-tone (halo + core) for depth, same technique as the crown
 * highlight ellipse. Sized and centered (x13-30, y53-78) to stay clear of
 * every tooth class's crown outline, canine included — the narrowest crown
 * still spans roughly x8-32 across that y-range.
 */
export const DECAY_HALO_PATH =
  "M12,62 C11,57 16,54 20,57 C25,54 30,58 28,63 C32,67 29,73 24,73 C23,78 17,78 16,73 C10,72 9,66 12,62 Z";
export const DECAY_CORE_PATH =
  "M16,64 C15,61 18,60 20,61 C23,60 25,62 24,65 C26,67 24,70 21,70 C20,72 17,72 16,70 C14,69 14,66 16,64 Z";

/**
 * Fracture mark — a jagged crack plus a small chipped-corner notch, drawn
 * over the crown when a tooth is charted as fractured. Same safe-zone
 * reasoning as the decay marks above.
 */
export const FRACTURE_CRACK_PATH = "M23,54 L16,63 L21,67 L14,76 L19,80 L15,88";
export const FRACTURE_CHIP_PATH = "M23,53 L30,53 C30,57 29,60 27,62 L21,58 Z";

export interface ThreadLine {
  d: string;
}

/**
 * Threaded implant markings, ringing the fixture from just below the
 * blunt tip (y20) up to the platform (y46). Hardcoded to exact approved
 * coordinates — thick, pronounced zig-zag/horizontal thread cuts.
 */
export const IMPLANT_THREADS: ThreadLine[] = [
  { d: "M12.5,46 L27.5,44" },
  { d: "M13.5,40 L26.5,38" },
  { d: "M14.5,34 L25.5,32" },
  { d: "M15.5,28 L24.5,26" },
  { d: "M16.5,22 L23.5,20" },
];

/** FDI position -> anatomical class, third molars get the 2-root variant. */
export function shapeFor(fdiNumber: number): ToothShape {
  const position = getPositionInQuadrant(fdiNumber);
  if (position === 1 || position === 2) return INCISOR;
  if (position === 3) return CANINE;
  if (position === 4 || position === 5) return PREMOLAR;
  if (position === 8) return MOLAR3;
  return MOLAR;
}

export { SHAPE_BY_TYPE };

/** Per-tooth viewBox — every tooth is drawn in the same local coordinate space. */
export const TOOTH_VIEWBOX = "0 0 40 100";

/**
 * Maxillary (upper) teeth render as authored (apex up). Mandibular (lower)
 * teeth reuse the identical path data, flipped vertically about the
 * mid-height so the root points down and the crown faces up correctly.
 */
export function getToothTransform(isUpper: boolean): string {
  return isUpper ? "translate(0,0)" : "translate(0,100) scale(1,-1)";
}
