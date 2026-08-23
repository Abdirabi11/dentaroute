import { Document, Page, View, Text, Svg, Path, StyleSheet } from "@react-pdf/renderer";
import { getAllToothLayouts, CHART_WIDTH, CHART_HEIGHT } from "@/lib/fdi/geometry";
import { calculatePricing, formatMinor } from "@/lib/pricing";
import { CONDITION_COLORS, UNTRACKED_TOOTH_COLOR, TOOTH_STROKE_COLOR } from "@/components/dental-chart/tooth-colors";
import type { Currency, PatientDetails, PlanTooth, Visit } from "@/lib/types";

const BRAND_INK = "#0f172a";
const BRAND_GOLD = "#a67c00";
const BRAND_MUTED = "#64748b";
const BRAND_HAIRLINE = "#e2e8f0";

const styles = StyleSheet.create({
  page: {
    paddingTop: 48,
    paddingBottom: 56,
    paddingHorizontal: 48,
    fontSize: 10,
    color: BRAND_INK,
    fontFamily: "Helvetica",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: 1.5,
    borderBottomColor: BRAND_GOLD,
  },
  clinicName: { fontSize: 18, fontFamily: "Helvetica-Bold", letterSpacing: 0.5 },
  offerLabel: {
    fontSize: 9,
    color: BRAND_GOLD,
    letterSpacing: 2,
    marginTop: 4,
    textTransform: "uppercase",
  },
  patientBlock: { alignItems: "flex-end" },
  patientName: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  muted: { color: BRAND_MUTED, fontSize: 9, marginTop: 2 },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    marginBottom: 8,
    marginTop: 20,
    textTransform: "uppercase",
    letterSpacing: 1,
    color: BRAND_INK,
  },
  chartRow: { flexDirection: "row", justifyContent: "center", marginVertical: 8 },
  visitBlock: { marginBottom: 14 },
  visitLabel: { fontSize: 10, fontFamily: "Helvetica-Bold", marginBottom: 6, color: BRAND_INK },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: BRAND_INK,
    paddingBottom: 4,
    marginBottom: 4,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: BRAND_HAIRLINE,
  },
  colTooth: { width: "10%", fontSize: 9 },
  colProcedure: { width: "48%", fontSize: 9 },
  colQty: { width: "12%", fontSize: 9, textAlign: "center" },
  colPrice: { width: "30%", fontSize: 9, textAlign: "right" },
  headerCell: { fontFamily: "Helvetica-Bold", fontSize: 8, textTransform: "uppercase", color: BRAND_MUTED },
  summaryBlock: {
    marginTop: 20,
    alignSelf: "flex-end",
    width: "55%",
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 3,
  },
  summaryLabel: { fontSize: 9, color: BRAND_MUTED },
  summaryValue: { fontSize: 9 },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1.5,
    borderTopColor: BRAND_GOLD,
  },
  totalLabel: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  totalValue: { fontSize: 14, fontFamily: "Helvetica-Bold", color: BRAND_GOLD },
  footer: {
    position: "absolute",
    bottom: 28,
    left: 48,
    right: 48,
    textAlign: "center",
    fontSize: 8,
    color: BRAND_MUTED,
  },
});

const PROCEDURE_LABELS: Record<string, string> = {
  FILLING: "Composite Filling",
  CROWN: "Ceramic Crown",
  BRIDGE: "Fixed Bridge",
  VENEER: "Porcelain Veneer",
  IMPLANT: "Dental Implant",
  ABUTMENT: "Implant Abutment & Crown",
  ROOT_CANAL: "Root Canal Treatment",
  EXTRACTION: "Extraction",
  BONE_GRAFT: "Bone Graft",
  SCALE_AND_POLISH: "Scale & Polish",
  WHITENING: "Professional Whitening",
  ORTHODONTIC_ALIGNER: "Orthodontic Aligner",
};

interface OfferDocumentProps {
  clinicName: string;
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: PlanTooth[];
  validUntil?: string;
}

function DentalChartPdf({ teeth }: { teeth: PlanTooth[] }) {
  const byFdi = Object.fromEntries(teeth.map((t) => [t.fdiNumber, t]));
  const layouts = getAllToothLayouts();

  return (
    <Svg width={280} height={(280 * CHART_HEIGHT) / CHART_WIDTH} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}>
      {layouts.map((layout) => {
        const tooth = byFdi[layout.fdiNumber];
        const fill = tooth ? CONDITION_COLORS[tooth.condition] : UNTRACKED_TOOTH_COLOR;
        return (
          <Path
            key={layout.fdiNumber}
            d={layout.pathD}
            fill={fill}
            stroke={TOOTH_STROKE_COLOR}
            strokeWidth={1}
          />
        );
      })}
    </Svg>
  );
}

export function OfferDocument({
  clinicName,
  patient,
  currency,
  headlineDiscountPercent,
  visits,
  teeth,
  validUntil,
}: OfferDocumentProps) {
  const pricing = calculatePricing({ teeth, currency, headlineDiscountPercent });
  const sortedVisits = [...visits].sort((a, b) => a.visitNumber - b.visitNumber);

  return (
    <Document title={`${clinicName} — Treatment Offer for ${patient.firstName} ${patient.lastName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.clinicName}>{clinicName}</Text>
            <Text style={styles.offerLabel}>Bespoke Treatment Offer</Text>
          </View>
          <View style={styles.patientBlock}>
            <Text style={styles.patientName}>
              {patient.firstName} {patient.lastName}
            </Text>
            {patient.email ? <Text style={styles.muted}>{patient.email}</Text> : null}
            {validUntil ? <Text style={styles.muted}>Valid until {validUntil}</Text> : null}
          </View>
        </View>

        <Text style={styles.sectionTitle}>Dental Chart</Text>
        <View style={styles.chartRow}>
          <DentalChartPdf teeth={teeth} />
        </View>

        <Text style={styles.sectionTitle}>Treatment Schedule</Text>
        {sortedVisits.map((visit) => {
          const lineItems = teeth.flatMap((tooth) =>
            tooth.procedures
              .filter((p) => p.visitNumber === visit.visitNumber)
              .map((p) => ({ ...p, fdiNumber: tooth.fdiNumber })),
          );
          if (lineItems.length === 0) return null;

          return (
            <View key={visit.visitNumber} style={styles.visitBlock} wrap={false}>
              <Text style={styles.visitLabel}>{visit.label}</Text>
              <View style={styles.tableHeader}>
                <Text style={[styles.colTooth, styles.headerCell]}>Tooth</Text>
                <Text style={[styles.colProcedure, styles.headerCell]}>Procedure</Text>
                <Text style={[styles.colQty, styles.headerCell]}>Qty</Text>
                <Text style={[styles.colPrice, styles.headerCell]}>Price</Text>
              </View>
              {lineItems.map((item) => (
                <View key={item.id} style={styles.tableRow}>
                  <Text style={styles.colTooth}>{item.fdiNumber}</Text>
                  <Text style={styles.colProcedure}>
                    {item.description || PROCEDURE_LABELS[item.procedureType] || item.procedureType}
                  </Text>
                  <Text style={styles.colQty}>{item.quantity}</Text>
                  <Text style={styles.colPrice}>
                    {formatMinor(item.unitPriceMinor * item.quantity, currency)}
                  </Text>
                </View>
              ))}
            </View>
          );
        })}

        <View style={styles.summaryBlock}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Subtotal</Text>
            <Text style={styles.summaryValue}>{formatMinor(pricing.subtotalMinor, currency)}</Text>
          </View>
          {headlineDiscountPercent > 0 ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>{headlineDiscountPercent}% Loyalty Discount</Text>
              <Text style={styles.summaryValue}>
                −{formatMinor(pricing.effectiveDiscountMinor, currency)}
              </Text>
            </View>
          ) : null}
          {pricing.effectiveDiscountMinor < pricing.headlineDiscountMinor ? (
            <Text style={styles.muted}>
              Implants and bone grafts are priced at cost and are not eligible for the
              loyalty discount.
            </Text>
          ) : null}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total Investment</Text>
            <Text style={styles.totalValue}>{formatMinor(pricing.totalMinor, currency)}</Text>
          </View>
        </View>

        <Text style={styles.footer} fixed>
          {clinicName} · This treatment plan is an estimate and may change following clinical review.
        </Text>
      </Page>
    </Document>
  );
}
