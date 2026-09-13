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
import type { PdfTranslator } from "./get-pdf-translator";
import { pdfFontFamily } from "./theme";
import type { PdfLocale } from "./resolve-locale";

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
// Titanium metallic gray, not the previous dark teal — a real implant
// fixture is machined titanium, and the teal (however print-legible) read
// as an unnatural dark green/teal color unrelated to any real material.
const PDF_IMPLANT_FILL = "#B0B8C1";
const PDF_IMPLANT_STROKE = "#4A5568";
// A lighter gray than the screw body — the abutment is a separate,
// visually distinct titanium component clamped onto the fixture, not a
// continuation of the same part, so it gets its own (still metallic) tone.
const PDF_ABUTMENT_FILL = "#CBD5E1";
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

interface LegendEntry {
  key: keyof ToothFlags;
  label: string;
  swatch: string;
  edge: string;
  dashed?: boolean;
}

/** Legend entries in display order per view — swatch colors match the
 * high-contrast fills above so the legend and the teeth never disagree.
 * A function (not a module-level constant) because the label text now
 * depends on the caller's resolved `t` — there is no locale-agnostic
 * "the" legend anymore. */
function getLegendEntries(viewType: ChartPdfViewType, t: PdfTranslator): LegendEntry[] {
  if (viewType === "pre") {
    return [
      { key: "missing", label: t("chartLegend.pre.missing"), swatch: "#FFFFFF", edge: PDF_MISSING_STROKE, dashed: true },
      { key: "implant", label: t("chartLegend.pre.implant"), swatch: PDF_IMPLANT_FILL, edge: PDF_IMPLANT_STROKE },
      { key: "crown", label: t("chartLegend.pre.crown"), swatch: PDF_CROWN_FILL, edge: PDF_CROWN_STROKE },
      { key: "rootcanal", label: t("chartLegend.pre.rootcanal"), swatch: "#E4572E", edge: "#B33F1F" },
      { key: "decayed", label: t("chartLegend.pre.decayed"), swatch: DECAY_CORE_FILL, edge: DECAY_CORE_STROKE },
      { key: "fractured", label: t("chartLegend.pre.fractured"), swatch: FRACTURE_CHIP_FILL, edge: FRACTURE_CHIP_STROKE },
    ];
  }
  return [
    { key: "missing", label: t("chartLegend.plan.missing"), swatch: "#FFFFFF", edge: PDF_MISSING_STROKE, dashed: true },
    { key: "implant", label: t("chartLegend.plan.implant"), swatch: PDF_IMPLANT_FILL, edge: PDF_IMPLANT_STROKE },
    { key: "crown", label: t("chartLegend.plan.crown"), swatch: PDF_CROWN_FILL, edge: PDF_CROWN_STROKE },
    { key: "veneer", label: t("chartLegend.plan.veneer"), swatch: PDF_VENEER_FILL, edge: PDF_VENEER_STROKE },
    { key: "rootcanal", label: t("chartLegend.plan.rootcanal"), swatch: "#E4572E", edge: "#B33F1F" },
    { key: "filling", label: t("chartLegend.plan.filling"), swatch: PDF_FILLING_MARKER, edge: PDF_FILLING_MARKER_STROKE },
  ];
}

// Was a plain `StyleSheet.create(...)` constant; now a function of `locale`
// for the same reason lib/pdf/theme.ts's `getSharedStyles` is — the legend's
// own `flexDirection: "row"` stays unreversed for every locale (see this
// file's own doc comment on `ChartPdf` for why), but its text still needs
// the Arabic font family when `locale === "ar"`.
function getLegendStyles(locale: PdfLocale) {
  return StyleSheet.create({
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
    label: { fontSize: 8.5, fontFamily: pdfFontFamily(locale, true), color: "#0B1220" },
    count: { fontSize: 8.5, fontFamily: pdfFontFamily(locale, true), color: "#8A94A6" },
  });
}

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
  /** Required, not optional — see lib/pdf/get-pdf-translator.ts: there is no
   * "render this chart without a resolved locale" path, the legend has no
   * locale-agnostic default to fall back to. */
  t: PdfTranslator;
  /** Only used to pick the legend's font family (see `getLegendStyles`) —
   * the odontogram itself and the legend's `flexDirection` never change per
   * locale, per this component's own doc comment below. */
  locale: PdfLocale;
}

/**
 * The odontogram in react-pdf primitives, plus its legend. Reuses the exact
 * same geometry and visual-decision modules as the web chart
 * (`RealisticChart`) — only the rendering primitives differ (`<Path>` vs
 * `<path>`, `<G>` vs `<g>`), colors are print-specific (see above), and
 * layout is computed here since react-pdf has no CSS grid.
 *
 * The outer `direction: "ltr"` is defensive, not a fix for an observed bug:
 * the odontogram's FDI numbering has a real anatomical meaning (upper-right
 * quadrant stays upper-right) and must never mirror regardless of the PDF's
 * language, and the legend below deliberately keeps `flexDirection: "row"`
 * for every locale too, unreversed, since it's a fixed key, not reading
 * content — but pinning the container explicitly means neither depends on
 * inheriting the right direction from whatever page embeds this next.
 */
export function ChartPdf({ teeth, width = 440, viewType, t, locale }: ChartPdfProps) {
  const legendStyles = getLegendStyles(locale);
  const byFdi = Object.fromEntries(teeth.map((tooth) => [tooth.fdiNumber, tooth]));
  const height = (width * CHART_H) / CHART_W;

  const rowY = (isUpper: boolean) => (isUpper ? 0 : TOOTH_H + MIDLINE_BAND);

  const entries = getLegendEntries(viewType, t);
  const counts = Object.fromEntries(entries.map((e) => [e.key, 0])) as Record<string, number>;
  for (const fdi of [...UPPER_ROW, ...LOWER_ROW]) {
    const flags = flagsForView(byFdi[fdi], viewType);
    for (const entry of entries) if (flags[entry.key]) counts[entry.key]++;
  }

  return (
    <View style={{ direction: "ltr" }}>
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
            <LegendMark entry={entry} legendStyles={legendStyles} />
            <Text style={legendStyles.label}>{entry.label}</Text>
            <Text style={legendStyles.count}>{counts[entry.key]}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * The legend's per-entry swatch. Every finding gets the same plain filled
 * square *except* "Fractured": a solid tan square reads as generic/
 * unlabeled at legend scale (repeatedly reported as looking like a plain
 * "yellow box," even though its fill is the correct `FRACTURE_CHIP_FILL`
 * tan, not yellow — the color alone just isn't a distinctive enough legend
 * mark). Drawing the same jagged crack shape the tooth itself gets makes
 * the mark unambiguous regardless of exactly how its fill color reads.
 */
function LegendMark({
  entry,
  legendStyles,
}: {
  entry: LegendEntry;
  legendStyles: ReturnType<typeof getLegendStyles>;
}) {
  if (entry.key === "fractured") {
    return (
      <Svg width={11} height={11} viewBox="0 0 11 11">
        <Rect x={0.5} y={0.5} width={10} height={10} rx={2.5} fill={entry.swatch} stroke={entry.edge} strokeWidth={1} />
        <Path
          d="M3.2,1.4 L6.1,4.9 L4.3,6.3 L7.4,9.6"
          fill="none"
          stroke={entry.edge}
          strokeWidth={1}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }

  return (
    <View
      style={[
        legendStyles.dot,
        { backgroundColor: entry.swatch, borderColor: entry.edge, borderStyle: entry.dashed ? "dashed" : "solid" },
      ]}
    />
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
  // fracture off unconditionally: those are pure pathology findings, never
  // a restoration, so a fractured or decayed tooth with no plan yet still
  // renders as a clean slate the instant this page proposes work on it.
  const naturalFlags =
    viewType === "pre"
      ? conditionsFlags(tooth?.conditions ?? [])
      : { ...fullFlags(tooth), decayed: false, fractured: false };

  // Checked directly against the raw procedure data, not a derived flag: a
  // Crown, Veneer, Implant or Bridge *planned* on this tooth is a major
  // restoration that clinically replaces or fully caps the surface. Only
  // meaningful for the "Proposed Treatment Plan" page — "Current Clinical
  // Condition" must keep showing today's real, already-existing state even
  // when a restoration is merely *planned*, not yet placed.
  const hasRestoration =
    viewType === "plan" &&
    (tooth?.procedures ?? []).some((p) => RESTORATION_PROCEDURE_TYPES.includes(p.procedureType));

  // BRUTE-FORCE OVERRIDE. Every previous attempt (hiding the implant
  // abutment/threads, clearing `rootcanal`, wiping `tooth.conditions` to
  // `["HEALTHY"]`) cleared some *subset* of flags and kept finding another
  // combination that still leaked through — e.g. an `ABUTMENT` procedure
  // (a combined "implant + crown" line item, see `ProcedureType` in
  // lib/types.ts) sets `flags.crown` via `fullFlags`'s own
  // `PROCEDURE_FLAG` map without ever being in `RESTORATION_PROCEDURE_
  // TYPES`, so the conditions-wipe never triggered for it and a
  // pre-existing root canal or decay finding on that same tooth still
  // rendered. Rather than keep discovering combinations one at a time,
  // this throws the entire computed flags object away and rebuilds it from
  // nothing once `hasRestoration` is true: only `crown`/`veneer`/`implant`
  // survive (each independently — an implant-supported crown needs both),
  // and `missing`/`rootcanal`/`filling`/`decayed`/`fractured` are hard-set
  // to `false` in the object literal itself, not filtered out later, so
  // there is no code path left that can put a diagnostic/pathology mark on
  // a restored tooth in this view, regardless of which condition or
  // co-planned procedure would otherwise have produced it.
  const flags: ToothFlags = hasRestoration
    ? {
        missing: false,
        implant: naturalFlags.implant,
        crown: naturalFlags.crown,
        veneer: naturalFlags.veneer,
        rootcanal: false,
        filling: false,
        decayed: false,
        fractured: false,
      }
    : naturalFlags;

  // `flags.implant` is deliberately excluded from `hasMajorRestoration` —
  // that flag is what draws the abutment/threads in the first place, so it
  // can't also be the thing that hides them.
  const hasMajorRestoration = flags.crown || flags.veneer || hasRestoration;
  const hidesFillingMarker = hasMajorRestoration || flags.implant;
  const visual = computeToothVisual(fdi, flags);
  const transform = getToothTransform(isUpper);
  const labelY = isUpper ? y - 6 : y + TOOTH_H + 12;

  // Print-specific overrides — solid, saturated colors in place of the web
  // chart's pastel fills, only for the flags this task called out.
  const crownFill = flags.crown ? PDF_CROWN_FILL : visual.crownFill;
  const crownStroke = flags.crown ? PDF_CROWN_STROKE : visual.crownStroke;
  const crownStrokeWidth = flags.crown ? 1.8 : visual.crownStrokeWidth;

  return (
    <G>
      <G transform={`translate(${x},${y})`}>
        <G transform={transform}>
          {visual.showAnatomy ? (
            <G>
              {flags.implant ? (
                <G>
                  <Path d={SCREW_PATH} fill="#B0B8C1" stroke="#4A5568" strokeWidth={1} strokeLinejoin="round" />
                  {IMPLANT_THREADS.map((t, i) => (
                    <Path key={`thread-${i}`} d={t.d} fill="none" stroke="#4A5568" strokeWidth={1.5} strokeLinecap="round" />
                  ))}
                  <Path d={ABUTMENT_PATH} fill="#CBD5E1" stroke="#4A5568" strokeWidth={1} strokeLinejoin="round" />
                </G>
              ) : (
                shape.roots.map((d, i) => (
                  <Path key={i} d={d} fill={ROOT_FILL} stroke={ROOT_LINE} strokeWidth={0.9} />
                ))
              )}

              <Path d={shape.crown} fill={crownFill} stroke={crownStroke} strokeWidth={crownStrokeWidth} />
              {flags.crown && viewType !== "plan" ? (
                // Opacity matches the web chart's shine highlight exactly
                // (RealisticChart.tsx) — a dimmer PDF-only value here made
                // the print crown look flatter/duller than the screen one.
                // This is the actual source of the repeatedly-reported "dot
                // on every crown": a semi-transparent *white* ellipse over
                // the pale-blue `PDF_CROWN_FILL` composites into a distinct
                // light cyan oval, not a leftover diagnostic marker at all —
                // it's the crown's own gloss highlight, applied to every
                // single crowned tooth unconditionally. It's a legitimate
                // detail on the "Current Clinical Condition" page (an
                // already-existing crown really does have a glossy
                // finish), so it's only suppressed for "Proposed Treatment
                // Plan" — the page it was actually being reported on —
                // leaving a flat, clean crown fill there instead.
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
