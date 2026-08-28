import { Circle, Ellipse, G, Path, Rect, StyleSheet, Svg, Text as SvgText, View, Text } from "@react-pdf/renderer";
import { LOWER_ROW, UPPER_ROW } from "@/lib/fdi/constants";
import {
  ABUTMENT_PATH,
  DECAY_CORE_PATH,
  DECAY_HALO_PATH,
  FRACTURE_CHIP_PATH,
  FRACTURE_CRACK_PATH,
  GHOST_PATH,
  IMPLANT_THREADS,
  SCREW_PATH,
  getToothTransform,
  shapeFor,
} from "@/lib/fdi/geometry";
import {
  DECAY_CORE_FILL,
  DECAY_CORE_STROKE,
  DECAY_HALO_FILL,
  FRACTURE_CHIP_FILL,
  FRACTURE_CHIP_STROKE,
  FRACTURE_CRACK_STROKE,
  ROOT_FILL,
  ROOT_LINE,
  computeToothVisual,
  conditionsFlags,
  fullFlags,
  treatmentPlanPanelFlags,
  type ToothFlags,
} from "@/lib/fdi/tooth-visuals";
import type { PlanTooth } from "@/lib/types";

// `react-pdf`'s SVGTextProps type omits `fontSize` even though the renderer
// reads it from resolved style at draw time (see @react-pdf/render's
// renderSvgText) — the `as never` sidesteps that type gap for this one value.
const LABEL_STYLE = { fontSize: 9.5 } as never;

const TOOTH_W = 40;
const TOOTH_H = 100;
const GAP = 4;
const MIDLINE_BAND = 26;
const ROW_W = 16 * TOOTH_W + 15 * GAP;
const CHART_W = ROW_W;
const CHART_H = TOOTH_H * 2 + MIDLINE_BAND;

/**
 * Solid, saturated colors reserved for print — the web chart's pastel/
 * translucent fills (`lib/fdi/tooth-visuals.ts`) read fine on a light-grey
 * screen background but wash out to near-invisible on a pure white PDF
 * page. These are PDF-only, defined here rather than in `lib/fdi`, since
 * that module is shared with the (untouched, per this task) web chart —
 * changing a shared constant would silently reskin the web app too.
 *
 * Crown is the one exception: it intentionally matches the web chart's
 * exact light-blue (`crownFill`/`crownStroke` in tooth-visuals.ts) rather
 * than a print-saturated tone, at product request.
 */
const PDF_CROWN_FILL = "#DEF0F7";
const PDF_CROWN_STROKE = "#0B1F3A";
const PDF_IMPLANT_FILL = "#0F6B6D";
const PDF_IMPLANT_STROKE = "#073C3D";
const PDF_ABUTMENT_FILL = "#3FA8AA";
const PDF_VENEER_FILL = "rgba(15,139,141,0.32)";
const PDF_VENEER_STROKE = "#0B6B6D";
const PDF_FILLING_TINT = "rgba(59,130,246,0.34)";
const PDF_FILLING_MARKER = "#3B82F6";
const PDF_FILLING_MARKER_STROKE = "#1D4ED8";
const PDF_MISSING_STROKE = "#7C8AA0";

/** Which state of the mouth this chart draws — see `PdfTooth`'s flag choice. */
export type ChartPdfViewType = "pre" | "plan";

/**
 * Procedure types that fully cap or replace the tooth surface — checked
 * directly against `tooth.procedures` (rather than only the derived
 * `ToothFlags`) so the "hide everything underneath" bypass below is airtight
 * regardless of how conditions/procedures combine upstream. Typed as
 * `string[]`, not `ProcedureType[]`: this schema has no distinct "PONTIC"
 * procedure type (see `ProcedureType` in lib/types.ts) — a bridge's
 * replacement tooth is charted here as a `BRIDGE` procedure, which is the
 * closest real equivalent and is included instead.
 */
const RESTORATION_PROCEDURE_TYPES: string[] = ["CROWN", "VENEER", "IMPLANT", "BRIDGE"];

/** Legend entries in display order per view — swatch colors match the
 * high-contrast fills above so the legend and the teeth never disagree. */
const LEGEND_ENTRIES: Record<ChartPdfViewType, { key: keyof ToothFlags; label: string; swatch: string; edge: string; dashed?: boolean }[]> = {
  pre: [
    { key: "missing", label: "Missing", swatch: "#FFFFFF", edge: PDF_MISSING_STROKE, dashed: true },
    { key: "implant", label: "Existing Implant", swatch: PDF_IMPLANT_FILL, edge: PDF_IMPLANT_STROKE },
    { key: "crown", label: "Existing Crown", swatch: PDF_CROWN_FILL, edge: PDF_CROWN_STROKE },
    { key: "rootcanal", label: "Root Canal (existing)", swatch: "#E4572E", edge: "#B33F1F" },
    { key: "decayed", label: "Decayed", swatch: DECAY_CORE_FILL, edge: DECAY_CORE_STROKE },
    { key: "fractured", label: "Fractured", swatch: FRACTURE_CHIP_FILL, edge: FRACTURE_CHIP_STROKE },
  ],
  plan: [
    { key: "missing", label: "Missing", swatch: "#FFFFFF", edge: PDF_MISSING_STROKE, dashed: true },
    { key: "implant", label: "Implant", swatch: PDF_IMPLANT_FILL, edge: PDF_IMPLANT_STROKE },
    { key: "crown", label: "Crown", swatch: PDF_CROWN_FILL, edge: PDF_CROWN_STROKE },
    { key: "veneer", label: "Veneer Laminate", swatch: PDF_VENEER_FILL, edge: PDF_VENEER_STROKE },
    { key: "rootcanal", label: "Root Canal", swatch: "#E4572E", edge: "#B33F1F" },
    { key: "filling", label: "Filling / Bonding", swatch: PDF_FILLING_MARKER, edge: PDF_FILLING_MARKER_STROKE },
  ],
};

const legendStyles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginTop: 16, gap: 8 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#E4EAF2",
    borderRadius: 999,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  dot: { width: 9, height: 9, borderRadius: 3, borderWidth: 1.3 },
  label: { fontSize: 8.5, fontFamily: "Helvetica-Bold", color: "#0B1220" },
  count: { fontSize: 8.5, fontFamily: "Helvetica-Bold", color: "#8A94A6" },
});

/** Flags for one tooth, per the chart's view — same split established for
 * the web chart: Pre-Treatment reads findings only; Treatment Plan reads
 * planned procedures only (never an existing condition of the same kind),
 * so an existing crown never inflates the "planned Crown" legend count. */
function flagsForView(tooth: PlanTooth | undefined, viewType: ChartPdfViewType): ToothFlags {
  return viewType === "pre" ? conditionsFlags(tooth?.conditions ?? []) : treatmentPlanPanelFlags(tooth);
}

interface ChartPdfProps {
  teeth: PlanTooth[];
  width?: number;
  viewType: ChartPdfViewType;
}

/**
 * The odontogram in react-pdf primitives, plus its legend. Reuses the exact
 * same geometry and visual-decision modules as the web chart
 * (`RealisticChart`) — only the rendering primitives differ (`<Path>` vs
 * `<path>`, `<G>` vs `<g>`), colors are print-specific (see above), and
 * layout is computed here since react-pdf has no CSS grid.
 */
export function ChartPdf({ teeth, width = 440, viewType }: ChartPdfProps) {
  const byFdi = Object.fromEntries(teeth.map((t) => [t.fdiNumber, t]));
  const height = (width * CHART_H) / CHART_W;

  const rowY = (isUpper: boolean) => (isUpper ? 0 : TOOTH_H + MIDLINE_BAND);

  const entries = LEGEND_ENTRIES[viewType];
  const counts = Object.fromEntries(entries.map((e) => [e.key, 0])) as Record<string, number>;
  for (const fdi of [...UPPER_ROW, ...LOWER_ROW]) {
    const flags = flagsForView(byFdi[fdi], viewType);
    for (const entry of entries) if (flags[entry.key]) counts[entry.key]++;
  }

  return (
    <View>
      <Svg width={width} height={height} viewBox={`0 0 ${CHART_W} ${CHART_H}`}>
        <Rect x={0} y={0} width={CHART_W} height={CHART_H} fill="#F5F8FC" rx={16} />

        <Path
          d={`M0,${TOOTH_H + MIDLINE_BAND / 2} L${CHART_W},${TOOTH_H + MIDLINE_BAND / 2}`}
          stroke="#DFE7F1"
          strokeWidth={1}
        />

        {UPPER_ROW.map((fdi, i) => (
          <PdfTooth key={fdi} fdi={fdi} tooth={byFdi[fdi]} isUpper x={i * (TOOTH_W + GAP)} y={rowY(true)} viewType={viewType} />
        ))}
        {LOWER_ROW.map((fdi, i) => (
          <PdfTooth key={fdi} fdi={fdi} tooth={byFdi[fdi]} isUpper={false} x={i * (TOOTH_W + GAP)} y={rowY(false)} viewType={viewType} />
        ))}
      </Svg>

      <View style={legendStyles.wrap}>
        {entries.map((entry) => (
          <View key={entry.key} style={legendStyles.pill}>
            <View
              style={[
                legendStyles.dot,
                { backgroundColor: entry.swatch, borderColor: entry.edge, borderStyle: entry.dashed ? "dashed" : "solid" },
              ]}
            />
            <Text style={legendStyles.label}>{entry.label}</Text>
            <Text style={legendStyles.count}>{counts[entry.key]}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function PdfTooth({
  fdi,
  tooth,
  isUpper,
  x,
  y,
  viewType,
}: {
  fdi: number;
  tooth: PlanTooth | undefined;
  isUpper: boolean;
  x: number;
  y: number;
  viewType: ChartPdfViewType;
}) {
  const shape = shapeFor(fdi);
  // The tooth *graphic* still needs the combined existing + planned picture
  // (fullFlags) regardless of view, same as the web chart — the legend
  // above uses the stricter per-view flags, but the drawing itself should
  // always show the true state of the tooth. Treatment Plan forces decay/
  // fracture off: those are pure pathology findings, never a restoration,
  // so a fractured or decayed tooth renders as a clean slate the instant
  // the plan proposes work on it.
  const flags =
    viewType === "pre"
      ? conditionsFlags(tooth?.conditions ?? [])
      : { ...fullFlags(tooth), decayed: false, fractured: false };
  const visual = computeToothVisual(fdi, flags);
  const transform = getToothTransform(isUpper);
  const labelY = isUpper ? y - 6 : y + TOOTH_H + 12;

  // Print-specific overrides — solid, saturated colors in place of the web
  // chart's pastel fills, only for the flags this task called out.
  const crownFill = flags.crown ? PDF_CROWN_FILL : visual.crownFill;
  const crownStroke = flags.crown ? PDF_CROWN_STROKE : visual.crownStroke;
  const crownStrokeWidth = flags.crown ? 1.8 : visual.crownStrokeWidth;

  // Strict bypass: a Crown, Veneer, Implant or Bridge *planned* on this
  // tooth is a major restoration that clinically replaces or fully caps the
  // surface — any smaller condition/procedure marker sitting underneath it
  // must never render, or it shows through/around the bigger restoration as
  // a stray colored dot (the implant fixture's own teal abutment/threads
  // being the recurring offender). Checked only for the "Proposed Treatment
  // Plan" page (`viewType === "plan"`) — the "Current Clinical Condition"
  // page must keep showing today's real, already-existing state even when a
  // crown/veneer is merely *planned*, not yet placed, so a not-yet-done
  // procedure must never suppress a marker there.
  const hasRestoration =
    viewType === "plan" &&
    (tooth?.procedures ?? []).some((p) => RESTORATION_PROCEDURE_TYPES.includes(p.procedureType));

  // `flags.implant` is deliberately excluded from `hasMajorRestoration` —
  // that flag is what draws the abutment/threads in the first place, so it
  // can't also be the thing that hides them.
  const hasMajorRestoration = flags.crown || flags.veneer || hasRestoration;
  const hidesFillingMarker = hasMajorRestoration || flags.implant;

  return (
    <G>
      <G transform={`translate(${x},${y})`}>
        <G transform={transform}>
          {visual.showAnatomy ? (
            <G>
              {flags.implant ? (
                <G>
                  <Path d={SCREW_PATH} fill={PDF_IMPLANT_FILL} stroke={PDF_IMPLANT_STROKE} strokeWidth={1.1} />
                  {/* An implant-supported crown or veneer hides the fixture's
                      abutment/threads clinically — they sit right at the
                      gumline (y 52-63), the same band the crown shape starts
                      from, so once a crown or veneer is planned on top these
                      would otherwise show as stray teal "dots" poking
                      through/around the restoration. */}
                  {!hasMajorRestoration ? (
                    <G>
                      {IMPLANT_THREADS.map((t, i) => (
                        <Path key={i} d={t.d} fill="none" stroke={PDF_IMPLANT_STROKE} strokeWidth={1} />
                      ))}
                      <Path d={ABUTMENT_PATH} fill={PDF_ABUTMENT_FILL} stroke={PDF_IMPLANT_STROKE} strokeWidth={1} />
                    </G>
                  ) : null}
                </G>
              ) : (
                shape.roots.map((d, i) => (
                  <Path key={i} d={d} fill={ROOT_FILL} stroke={ROOT_LINE} strokeWidth={0.9} />
                ))
              )}

              <Path d={shape.crown} fill={crownFill} stroke={crownStroke} strokeWidth={crownStrokeWidth} />
              {flags.crown ? (
                // Opacity matches the web chart's shine highlight exactly
                // (RealisticChart.tsx) — a dimmer PDF-only value here made
                // the print crown look flatter/duller than the screen one.
                <Ellipse cx={15} cy={68} rx={3.4} ry={7} fill="rgba(255,255,255,.85)" transform="rotate(-14 15 68)" />
              ) : null}

              {shape.canals.map((d, i) => (
                <Path key={i} d={d} fill="none" stroke={visual.canalStroke} strokeWidth={visual.canalStrokeWidth} />
              ))}

              {flags.decayed ? (
                <G>
                  <Path d={DECAY_HALO_PATH} fill={DECAY_HALO_FILL} />
                  <Path d={DECAY_CORE_PATH} fill={DECAY_CORE_FILL} stroke={DECAY_CORE_STROKE} strokeWidth={0.6} />
                </G>
              ) : null}

              {flags.fractured ? (
                <G>
                  <Path d={FRACTURE_CHIP_PATH} fill={FRACTURE_CHIP_FILL} stroke={FRACTURE_CHIP_STROKE} strokeWidth={0.8} />
                  <Path d={FRACTURE_CRACK_PATH} fill="none" stroke={FRACTURE_CRACK_STROKE} strokeWidth={1.4} />
                </G>
              ) : null}

              {flags.veneer ? (
                <Path d={shape.crown} fill={PDF_VENEER_FILL} stroke={PDF_VENEER_STROKE} strokeWidth={2.4} />
              ) : null}

              {flags.filling && !hidesFillingMarker ? (
                // react-pdf's SVG subset has no pattern-fill support, so the
                // web chart's diagonal hatch becomes a flat (but bolder,
                // print-legible) tint here instead. Suppressed once a Crown,
                // Veneer or Implant is also planned on this tooth — those
                // restorations render last in this same tree and fully cap
                // the surface, so a filling marker drawn afterwards would
                // otherwise sit on top of (not under) the bigger restoration.
                <G>
                  <Path d={shape.crown} fill={PDF_FILLING_TINT} />
                  <Circle cx={20} cy={76} r={5} fill={PDF_FILLING_MARKER} stroke={PDF_FILLING_MARKER_STROKE} strokeWidth={1.1} />
                </G>
              ) : null}
            </G>
          ) : null}

          {flags.missing ? <Path d={GHOST_PATH} fill="none" stroke={PDF_MISSING_STROKE} strokeWidth={1.8} strokeDasharray="4 3" /> : null}
        </G>
      </G>

      <SvgText x={x + TOOTH_W / 2} y={labelY} textAnchor="middle" fill="#5B6675" style={LABEL_STYLE}>
        {fdi}
      </SvgText>
    </G>
  );
}
