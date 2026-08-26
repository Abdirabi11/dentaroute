import { Document, Page, View, Text, StyleSheet } from "@react-pdf/renderer";
import { ChartPdf } from "@/lib/pdf/ChartPdf";
import { BeforeAfterPage, VipPackagePage } from "@/lib/pdf/MarketingSections";
import { PatientRecordsPage } from "@/lib/pdf/PatientRecordsPage";
import { COLOR, s } from "@/lib/pdf/theme";
import { calculatePricing, formatMinor } from "@/lib/pricing";
import { PROCEDURE_LABELS } from "@/lib/procedure-labels";
import type { Currency, PatientDetails, PatientMediaItem, PlanTooth, Visit } from "@/lib/types";

const styles = StyleSheet.create({
  /* ── Cover page ──────────────────────────────────────────────────────── */
  coverTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  coverKicker: { fontSize: 11, color: COLOR.gold, letterSpacing: 3, textTransform: "uppercase" },
  coverBody: { marginTop: "auto", marginBottom: "auto" },
  coverClinicName: { fontSize: 40, fontFamily: "Helvetica-Bold", letterSpacing: 0.5 },
  coverRule: { width: 72, height: 2.5, backgroundColor: COLOR.gold, marginTop: 22, marginBottom: 22 },
  coverSubtitle: { fontSize: 14, color: "#C7D2DB", letterSpacing: 0.5 },
  coverFooter: {
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.18)",
    paddingTop: 22,
  },
  coverFooterLabel: { fontSize: 10, color: "#8A94A6", textTransform: "uppercase", letterSpacing: 1.5 },
  coverPatientName: { fontSize: 20, fontFamily: "Helvetica-Bold", color: COLOR.white, marginTop: 5 },
  coverDate: { fontSize: 11, color: "#C7D2DB", marginTop: 5 },
  coverFooterRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  coverFooterRight: { alignItems: "flex-end" },
  coverPreparedBy: { fontSize: 15, fontFamily: "Helvetica-Bold", color: COLOR.white, marginTop: 5, textAlign: "right" },

  /* ── Patient info — editorial list, not a grid of boxes ─────────────── */
  patientTitleRule: { width: 48, height: 1.5, backgroundColor: COLOR.gold, marginBottom: 26 },
  infoList: { marginTop: 2 },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    paddingVertical: 17,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.hairline,
  },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { fontSize: 9.5, color: COLOR.gold, textTransform: "uppercase", letterSpacing: 2.2 },
  infoValue: { fontSize: 15, fontFamily: "Helvetica", color: COLOR.navy },

  /* ── Chart ───────────────────────────────────────────────────────────── */
  chartSectionTitle: { fontSize: 14, fontFamily: "Helvetica-Bold", color: COLOR.navy, marginBottom: 4 },
  chartCaption: { fontSize: 10, color: COLOR.muted, marginBottom: 14 },
  chartRow: { flexDirection: "row", justifyContent: "center", marginBottom: 30 },

  /* ── Treatment schedule ──────────────────────────────────────────────── */
  visitBlock: { marginBottom: 20 },
  visitHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLOR.navy,
    borderRadius: 5,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 6,
  },
  visitLabel: { fontSize: 12.5, fontFamily: "Helvetica-Bold", color: COLOR.white, letterSpacing: 0.5 },
  visitSubtotal: { fontSize: 11.5, color: "#C7D2DB" },
  tableHeader: {
    flexDirection: "row",
    paddingBottom: 6,
    marginBottom: 3,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.navy,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 6,
    paddingHorizontal: 3,
    borderBottomWidth: 0.5,
    borderBottomColor: COLOR.hairline,
  },
  tableRowAlt: { backgroundColor: COLOR.enamel },
  colTooth: { width: "10%", fontSize: 10.5 },
  colProcedure: { width: "48%", fontSize: 10.5 },
  colQty: { width: "12%", fontSize: 10.5, textAlign: "center" },
  colPrice: { width: "30%", fontSize: 10.5, textAlign: "right", fontFamily: "Helvetica-Bold" },
  headerCell: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: COLOR.muted,
  },

  /* ── Financial summary ───────────────────────────────────────────────── */
  summaryBlock: { marginTop: 22, alignSelf: "flex-end", width: "60%" },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },
  summaryLabel: { fontSize: 11, color: COLOR.muted },
  summaryValue: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  exemptNote: { fontSize: 9, color: COLOR.muted, marginTop: 3, marginBottom: 3 },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: COLOR.navy,
    borderRadius: 5,
  },
  totalLabel: { fontSize: 14, fontFamily: "Helvetica-Bold", color: COLOR.white, letterSpacing: 0.5 },
  totalValue: { fontSize: 22, fontFamily: "Helvetica-Bold", color: COLOR.gold },
});

const GENDER_LABELS: Record<string, string> = {
  MALE: "Male",
  FEMALE: "Female",
  OTHER: "Other",
  UNDISCLOSED: "Prefer not to say",
};

interface OfferDocumentProps {
  clinicName: string;
  agentName: string;
  doctorName: string;
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: PlanTooth[];
  media: PatientMediaItem[];
  validUntil?: string;
  generatedAt: string;
}

function PageFooter({ clinicName, page }: { clinicName: string; page: string }) {
  return (
    <View style={s.footer} fixed>
      <Text>{clinicName} · This treatment plan is an estimate and may change following clinical review.</Text>
      <Text render={({ pageNumber, totalPages }) => `${page} · ${pageNumber} / ${totalPages}`} />
    </View>
  );
}

// `fixed` repeats this on every physical page a single `<Page>` element
// flows onto (naturally, from overflow, or forced via `break`) — without it,
// only the first physical page would show a header once content spans more
// than one, e.g. the Treatment Schedule or the per-case gallery pages below.
function PageHeader({ clinicName, label }: { clinicName: string; label: string }) {
  return (
    <View style={s.pageHeader} fixed>
      <Text style={s.pageHeaderClinic}>{clinicName}</Text>
      <Text style={s.pageHeaderLabel}>{label}</Text>
    </View>
  );
}

export function OfferDocument({
  clinicName,
  agentName,
  doctorName,
  patient,
  currency,
  headlineDiscountPercent,
  visits,
  teeth,
  media,
  validUntil,
  generatedAt,
}: OfferDocumentProps) {
  const pricing = calculatePricing({ teeth, currency, headlineDiscountPercent });
  const sortedVisits = [...visits].sort((a, b) => a.visitNumber - b.visitNumber);
  const patientName = `${patient.firstName} ${patient.lastName}`.trim();

  return (
    <Document title={`${clinicName} — Treatment Offer for ${patientName}`}>
      {/* Page 1 — Cover */}
      <Page size="A4" style={s.coverPage}>
        <View style={styles.coverTop}>
          <Text style={styles.coverKicker}>Aesthetic & Restorative Dentistry</Text>
        </View>

        <View style={styles.coverBody}>
          <Text style={styles.coverClinicName}>{clinicName}</Text>
          <View style={styles.coverRule} />
          <Text style={styles.coverSubtitle}>Bespoke Treatment Proposal</Text>
        </View>

        <View style={styles.coverFooter}>
          <View style={styles.coverFooterRow}>
            <View>
              <Text style={styles.coverFooterLabel}>Prepared for</Text>
              <Text style={styles.coverPatientName}>{patientName || "Valued Patient"}</Text>
            </View>
            <View style={styles.coverFooterRight}>
              <Text style={styles.coverFooterLabel}>Prepared by</Text>
              <Text style={styles.coverPreparedBy}>
                {agentName}
                {doctorName ? ` for Dr. ${doctorName}` : ""}
              </Text>
            </View>
          </View>
          <Text style={styles.coverDate}>
            Generated {generatedAt}
            {validUntil ? ` · Valid until ${validUntil}` : ""}
          </Text>
        </View>
      </Page>

      {/* Page 2 — Patient information: an editorial label/value list, not a
          grid of boxes — thin hairline dividers and generous padding read
          like a luxury invoice rather than a spreadsheet. */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label="Patient Information" />
        <Text style={s.sectionTitle}>Patient Details</Text>
        <View style={styles.patientTitleRule} />

        <View style={styles.infoList}>
          {(
            [
              ["Case ID", patient.caseId || "—"],
              ["Full Name", patientName || "—"],
              ["Age", patient.age ? String(patient.age) : "—"],
              ["Gender", patient.gender ? GENDER_LABELS[patient.gender] : "—"],
              ["Country of Residence", patient.countryOfResidence || "—"],
              ["Email", patient.email || "—"],
              ["Phone", patient.phone || "—"],
            ] as const
          ).map(([label, value], i, arr) => (
            <View key={label} style={[styles.infoRow, i === arr.length - 1 ? styles.infoRowLast : undefined]}>
              <Text style={styles.infoLabel}>{label}</Text>
              <Text style={styles.infoValue}>{value}</Text>
            </View>
          ))}
        </View>

        <PageFooter clinicName={clinicName} page="Patient information" />
      </Page>

      {/* Page 3 — Patient records & X-rays (omitted entirely if none uploaded) */}
      <PatientRecordsPage clinicName={clinicName} media={media} />

      {/* Page 4 — Clinical assessment: both odontogram states, before ↔ after */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label="Clinical Assessment" />
        <Text style={s.sectionTitle}>Dental Chart</Text>

        <Text style={styles.chartSectionTitle}>Current Clinical Condition</Text>
        <Text style={styles.chartCaption}>Findings as charted — decay, fractures, missing teeth and existing restorations.</Text>
        <View style={styles.chartRow}>
          <ChartPdf teeth={teeth} viewType="pre" />
        </View>

        <Text style={styles.chartSectionTitle}>Proposed Treatment Plan</Text>
        <Text style={styles.chartCaption}>The same arch with every planned restoration layered on top.</Text>
        <View style={styles.chartRow}>
          <ChartPdf teeth={teeth} viewType="plan" />
        </View>

        <PageFooter clinicName={clinicName} page="Clinical assessment" />
      </Page>

      {/* Page 5 — Treatment schedule & financial summary */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label="Treatment Schedule" />
        <Text style={s.sectionTitle}>Treatment Schedule</Text>
        {sortedVisits.map((visit) => {
          const lineItems = teeth.flatMap((tooth) =>
            tooth.procedures
              .filter((p) => p.visitNumber === visit.visitNumber)
              .map((p) => ({ ...p, fdiNumber: tooth.fdiNumber })),
          );
          if (lineItems.length === 0) return null;
          const visitTotalMinor = lineItems.reduce((sum, i) => sum + i.unitPriceMinor * i.quantity, 0);

          return (
            <View key={visit.visitNumber} style={styles.visitBlock} wrap={false}>
              <View style={styles.visitHeader}>
                <Text style={styles.visitLabel}>{visit.label}</Text>
                <Text style={styles.visitSubtotal}>{formatMinor(visitTotalMinor, currency)}</Text>
              </View>
              <View style={styles.tableHeader}>
                <Text style={[styles.colTooth, styles.headerCell]}>Tooth</Text>
                <Text style={[styles.colProcedure, styles.headerCell]}>Procedure</Text>
                <Text style={[styles.colQty, styles.headerCell]}>Qty</Text>
                <Text style={[styles.colPrice, styles.headerCell]}>Price</Text>
              </View>
              {lineItems.map((item, i) => (
                <View key={item.id} style={[styles.tableRow, i % 2 === 1 ? styles.tableRowAlt : undefined]}>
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

        {/* `wrap={false}` (not `break`) — the block moves to the next page
            as a whole if it doesn't fit in the remaining space, so it never
            straddles a page boundary, but a short schedule doesn't leave a
            forced blank gap the way an unconditional `break` did. */}
        <View style={styles.summaryBlock} wrap={false}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Subtotal</Text>
            <Text style={styles.summaryValue}>{formatMinor(pricing.subtotalMinor, currency)}</Text>
          </View>
          {headlineDiscountPercent > 0 ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Discount ({headlineDiscountPercent}%)</Text>
              <Text style={styles.summaryValue}>
                −{formatMinor(pricing.effectiveDiscountMinor, currency)}
              </Text>
            </View>
          ) : null}
          {pricing.effectiveDiscountMinor < pricing.headlineDiscountMinor ? (
            <Text style={styles.exemptNote}>
              Implants and bone grafts are priced at cost and are not eligible for the discount.
            </Text>
          ) : null}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total Investment</Text>
            <Text style={styles.totalValue}>{formatMinor(pricing.totalMinor, currency)}</Text>
          </View>
        </View>

        <PageFooter clinicName={clinicName} page="Treatment schedule & financial summary" />
      </Page>

      {/* Page 6 — Case gallery (2-3 cases per page, flowing naturally) */}
      <BeforeAfterPage clinicName={clinicName} />

      {/* Page 7 — VIP package & accommodation */}
      <VipPackagePage clinicName={clinicName} />
    </Document>
  );
}
