/**
 * Pure SVG geometry for the FDI dental chart.
 *
 * No React import of any kind lives in this file. It returns plain data
 * (numbers and path `d` strings) so the exact same layout can be drawn by
 * a web `<path>` element and a `@react-pdf/renderer` `<Path>` element,
 * guaranteeing the on-screen chart and the exported PDF chart never drift
 * apart.
 */
import {
  ALL_FDI_TEETH,
  getPositionInQuadrant,
  getQuadrant,
  getToothClass,
  isUpperArch,
  type FdiToothClass,
} from "./constants";

export const CHART_WIDTH = 400;
export const CHART_HEIGHT = 260;

const CENTER_X = CHART_WIDTH / 2;
const UPPER_ARCH_CY = 85;
const LOWER_ARCH_CY = CHART_HEIGHT - 85;
const ARCH_RADIUS_X = 168;
const ARCH_RADIUS_Y = 80;
/** Angle swept from the midline (position 1) to the third molar (position 8). */
const MAX_ARCH_ANGLE = (75 * Math.PI) / 180;

/** Relative width multiplier per tooth class (molars are visually wider). */
const WIDTH_BY_CLASS: Record<FdiToothClass, number> = {
  "central-incisor": 20,
  "lateral-incisor": 18,
  canine: 20,
  "first-premolar": 20,
  "second-premolar": 20,
  "first-molar": 26,
  "second-molar": 26,
  "third-molar": 24,
};

const HEIGHT_BY_CLASS: Record<FdiToothClass, number> = {
  "central-incisor": 30,
  "lateral-incisor": 28,
  canine: 32,
  "first-premolar": 26,
  "second-premolar": 26,
  "first-molar": 24,
  "second-molar": 24,
  "third-molar": 22,
};

export interface ToothLayout {
  fdiNumber: number;
  quadrant: number;
  isUpper: boolean;
  /** Center x/y of the tooth's bounding box. */
  cx: number;
  cy: number;
  width: number;
  height: number;
  /** Degrees, rotation of the tooth so it faces the arch midline. */
  rotation: number;
  /** SVG path `d` attribute for the tooth shape, already rotated in place. */
  pathD: string;
}

/**
 * Angle (radians) along the arch for a given quadrant/position, measured
 * from the midline outward. Position 1 sits closest to 0 rad (midline);
 * position 8 (third molar) sits at MAX_ARCH_ANGLE. Kept well under 90deg
 * so `1 - cos(angle)` stays bounded and every tooth remains on-canvas.
 */
function angleForPosition(position: number): number {
  return (position / 8) * MAX_ARCH_ANGLE;
}

function isRightSide(quadrant: number): boolean {
  return quadrant === 1 || quadrant === 4;
}

/**
 * Builds a rounded-rectangle path centered at the origin, then rotates and
 * translates it into place. Returns an SVG/PDF-compatible `d` string.
 */
function roundedToothPath(
  cx: number,
  cy: number,
  width: number,
  height: number,
  rotationDeg: number,
): string {
  const rx = Math.min(width, height) * 0.28;
  const hw = width / 2;
  const hh = height / 2;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transform = ([x, y]: [number, number]): [number, number] => [
    cx + x * cos - y * sin,
    cy + x * sin + y * cos,
  ];

  // Rounded rect corner points (local space, before rotation/translation).
  const p = {
    topLeft: transform([-hw + rx, -hh]),
    topRight: transform([hw - rx, -hh]),
    rightTop: transform([hw, -hh + rx]),
    rightBottom: transform([hw, hh - rx]),
    bottomRight: transform([hw - rx, hh]),
    bottomLeft: transform([-hw + rx, hh]),
    leftBottom: transform([-hw, hh - rx]),
    leftTop: transform([-hw, -hh + rx]),
  };
  const corner = {
    topRight: transform([hw, -hh]),
    bottomRight2: transform([hw, hh]),
    bottomLeft2: transform([-hw, hh]),
    topLeft2: transform([-hw, -hh]),
  };

  const fmt = ([x, y]: [number, number]) => `${x.toFixed(2)},${y.toFixed(2)}`;

  return [
    `M ${fmt(p.topLeft)}`,
    `L ${fmt(p.topRight)}`,
    `Q ${fmt(corner.topRight)} ${fmt(p.rightTop)}`,
    `L ${fmt(p.rightBottom)}`,
    `Q ${fmt(corner.bottomRight2)} ${fmt(p.bottomRight)}`,
    `L ${fmt(p.bottomLeft)}`,
    `Q ${fmt(corner.bottomLeft2)} ${fmt(p.leftBottom)}`,
    `L ${fmt(p.leftTop)}`,
    `Q ${fmt(corner.topLeft2)} ${fmt(p.topLeft)}`,
    "Z",
  ].join(" ");
}

export function getToothLayout(fdiNumber: number): ToothLayout {
  const quadrant = getQuadrant(fdiNumber);
  const position = getPositionInQuadrant(fdiNumber);
  const toothClass = getToothClass(fdiNumber);
  const upper = isUpperArch(fdiNumber);
  const right = isRightSide(quadrant);

  const angle = angleForPosition(position);
  const archCy = upper ? UPPER_ARCH_CY : LOWER_ARCH_CY;
  const verticalSign = upper ? -1 : 1;

  // Offset outward from center along the arch ellipse; right side mirrors
  // to negative x, left side to positive x.
  const dx = ARCH_RADIUS_X * Math.sin(angle) * (right ? -1 : 1);
  const dy = verticalSign * ARCH_RADIUS_Y * (1 - Math.cos(angle));

  const cx = CENTER_X + dx;
  const cy = archCy + dy;

  const width = WIDTH_BY_CLASS[toothClass];
  const height = HEIGHT_BY_CLASS[toothClass];

  // Rotate the tooth so its long axis points toward the arch center.
  const rotationRad = Math.atan2(cx - CENTER_X, (cy - archCy) * verticalSign * -1);
  const rotation = (rotationRad * 180) / Math.PI;

  return {
    fdiNumber,
    quadrant,
    isUpper: upper,
    cx,
    cy,
    width,
    height,
    rotation,
    pathD: roundedToothPath(cx, cy, width, height, rotation),
  };
}

export function getAllToothLayouts(): ToothLayout[] {
  return ALL_FDI_TEETH.map(getToothLayout);
}
