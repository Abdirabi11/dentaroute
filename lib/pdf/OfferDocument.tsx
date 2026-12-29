import { Document, Page, View, Text, StyleSheet } from "@react-pdf/renderer";
import { ChartPdf } from "@/lib/pdf/ChartPdf";
import {
  AboutClinicPage,
  AccommodationPage,
  BeforeAfterPage,
  TreatmentPolicyPage,
  TreatmentsCatalogPage,
} from "@/lib/pdf/MarketingSections";
import { PatientRecordsPage } from "@/lib/pdf/PatientRecordsPage";
import { CLINIC_CONTACT } from "@/lib/pdf/clinic-contact";
import { COLOR, getSharedStyles, pdfFontFamily } from "@/lib/pdf/theme";
import type { PdfTranslator } from "@/lib/pdf/get-pdf-translator";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";
import { FooterDisclaimer, FooterPageNumber } from "@/lib/pdf/bidi";
import { calculatePricing, formatMinor } from "@/lib/pricing";
import { groupConditions, groupProcedureLineItems, type ProcedureLineItem } from "@/lib/treatment-schedule";
import type { Currency, PatientDetails, PatientMediaItem, PlanTooth, Visit } from "@/lib/types";

// `ChartPdf`'s own default (440) was sized to share a page with a second
// chart underneath it. Now that "Current Clinical Condition" and "Proposed
// Treatment Plan" each get a full page to themselves, there's room to let
// the odontogram itself grow — `ChartPdf`'s `width` prop scales the whole
// SVG uniformly (it sets the rendered size against a fixed `viewBox`, a true
// geometric scale, not a crop), so this is the one number that controls it.
// `contentPage`'s usable width is 595.28 (A4) - 2*50 padding = ~495.28;
// 480 fills almost all of it while leaving a small margin either side.
const CHART_WIDTH = 480;

// Was a plain `StyleSheet.create(...)` constant; now a function of `locale`
// for the same reason lib/pdf/theme.ts's `getSharedStyles` is — every
// `fontFamily: "Noto Sans Bold"` below has to resolve to the Arabic bold
// family instead when `locale === "ar"`. Called once per render (from
// `OfferDocument`, `PageFooter`, and `PageHeader` below), not per `<Text>`.
function getStyles(locale: PdfLocale) {
  const isRtl = locale === "ar";
  return StyleSheet.create({
    /* ── Cover page ────────────────────────────────────────────────────── */
    // Only one child ever renders here (the kicker) — `justifyContent`
    // alone (not `flexDirection`) is what actually moves it, since a single
    // flex child ignores row order entirely.
    coverTop: { flexDirection: "row", justifyContent: isRtl ? "flex-end" : "flex-start", alignItems: "flex-start" },
    coverKicker: { fontSize: 11, color: COLOR.gold, letterSpacing: 3, textTransform: "uppercase", textAlign: isRtl ? "right" : "left" },
    coverBody: { marginTop: "auto", marginBottom: "auto" },
    coverClinicName: {
      fontSize: 40,
      fontFamily: pdfFontFamily(locale, true),
      letterSpacing: 0.5,
      color: COLOR.luxuryGold,
      textAlign: isRtl ? "right" : "left",
    },
    coverRule: {
      width: 88,
      height: 3,
      backgroundColor: COLOR.luxuryGold,
      marginTop: 22,
      marginBottom: 22,
      alignSelf: isRtl ? "flex-end" : "flex-start",
    },
    coverSubtitle: { fontSize: 14, color: "#C7D2DB", letterSpacing: 0.5, textAlign: isRtl ? "right" : "left" },
    coverFooter: {
      borderTopWidth: 1,
      borderTopColor: "rgba(255,255,255,0.18)",
      paddingTop: 22,
    },
    coverFooterLabel: {
      fontSize: 10,
      color: "#8A94A6",
      textTransform: "uppercase",
      letterSpacing: 1.5,
      textAlign: isRtl ? "right" : "left",
    },
    coverPatientName: {
      fontSize: 20,
      fontFamily: pdfFontFamily(locale, true),
      color: COLOR.white,
      marginTop: 5,
      textAlign: isRtl ? "right" : "left",
    },
    coverDate: { fontSize: 11, color: "#C7D2DB", marginTop: 5, textAlign: isRtl ? "right" : "left" },
    // The attending Doctor definition's `specialty` (when one was selected),
    // shown as a small subtitle under their name/title — same muted
    // treatment as `coverDate`, deliberately unlabeled since it's plain
    // reference data, not a translated copy string.
    coverDoctorSpecialty: { fontSize: 10, color: "#8A94A6", marginTop: 2, textAlign: isRtl ? "left" : "right" },
    // Patient info (primary, "start" of reading) and the coordinator/doctor
    // block (secondary, "end") swap which side of the page they sit on for
    // Arabic — each still hugs whichever edge is now its own "outer" margin,
    // via `coverFooterRight`/`coverPreparedBy` below.
    coverFooterRow: { flexDirection: isRtl ? "row-reverse" : "row", justifyContent: "space-between", alignItems: "flex-start" },
    coverFooterRight: { alignItems: isRtl ? "flex-start" : "flex-end" },
    coverPreparedBy: {
      fontSize: 15,
      fontFamily: pdfFontFamily(locale, true),
      color: COLOR.white,
      marginTop: 5,
      textAlign: isRtl ? "left" : "right",
    },
    // Separates the "Attending Doctor" label from the "Treatment Coordinator"
    // value directly above it — `coverPreparedBy`'s own marginTop already
    // spaces a label from *its* value, this is the extra gap between the two
    // stacked label/value pairs themselves.
    coverFooterLabelSpaced: { marginTop: 10 },

    /* ── Patient info — a wrapping grid of modern "cards", not a list ───── */
    patientTitleRule: {
      width: 48,
      height: 1.5,
      backgroundColor: COLOR.gold,
      marginBottom: 26,
      alignSelf: isRtl ? "flex-end" : "flex-start",
    },
    infoGrid: { flexDirection: isRtl ? "row-reverse" : "row", flexWrap: "wrap", gap: 12 },
    infoCard: {
      width: "31%",
      backgroundColor: "#f8fafc",
      borderRadius: 6,
      paddingVertical: 14,
      paddingHorizontal: 16,
    },
    infoLabel: {
      fontSize: 9,
      color: COLOR.gold,
      textTransform: "uppercase",
      letterSpacing: 1.8,
      marginBottom: 6,
      textAlign: isRtl ? "right" : "left",
    },
    infoValue: { fontSize: 14, fontFamily: pdfFontFamily(locale, true), color: COLOR.navy, textAlign: isRtl ? "right" : "left" },

    /* ── Chart ─────────────────────────────────────────────────────────── */
    chartCaption: { fontSize: 10, color: COLOR.muted, marginBottom: 14, textAlign: isRtl ? "right" : "left" },
    chartRow: { flexDirection: "row", justifyContent: "center", marginBottom: 30 },

    /* ── Pre-Treatment Conditions table ───────────────────────────────── */
    conditionsBlock: { marginTop: -6, marginBottom: 30 },
    conditionsTitle: {
      fontSize: 11,
      fontFamily: pdfFontFamily(locale, true),
      color: COLOR.luxuryNavy,
      textTransform: "uppercase",
      letterSpacing: 1.5,
      marginBottom: 8,
      textAlign: isRtl ? "right" : "left",
    },
    conditionsHeaderRow: {
      flexDirection: isRtl ? "row-reverse" : "row",
      backgroundColor: COLOR.luxuryNavy,
      borderRadius: 4,
      paddingVertical: 7,
      paddingHorizontal: 10,
      marginBottom: 2,
    },
    conditionsHeaderCell: {
      fontFamily: pdfFontFamily(locale, true),
      fontSize: 8.5,
      textTransform: "uppercase",
      letterSpacing: 1,
      color: COLOR.luxuryGold,
    },
    conditionsRow: {
      flexDirection: isRtl ? "row-reverse" : "row",
      alignItems: "center",
      paddingVertical: 7,
      paddingHorizontal: 10,
      borderBottomWidth: 0.5,
      borderBottomColor: COLOR.hairline,
    },
    conditionsRowAlt: { backgroundColor: COLOR.offWhite },
    condFindingCol: {
      width: "38%",
      fontSize: 10,
      fontFamily: pdfFontFamily(locale, true),
      color: COLOR.luxuryNavy,
      textAlign: isRtl ? "right" : "left",
    },
    // The gutter faces whichever column now sits next to this one — the
    // right side once `conditionsHeaderRow`/`conditionsRow` reverse for
    // Arabic, not a fixed edge.
    condTeethCol: {
      width: "42%",
      fontSize: 10,
      color: COLOR.slate,
      flexWrap: "wrap",
      paddingRight: isRtl ? 0 : 8,
      paddingLeft: isRtl ? 8 : 0,
      textAlign: isRtl ? "right" : "left",
    },
    // Deliberately still unconditionally right-aligned — a count column
    // reads naturally right-aligned in both directions, same convention as
    // `colTotal` below.
    condCountCol: { width: "20%", fontSize: 10, fontFamily: pdfFontFamily(locale, true), color: COLOR.luxuryNavy, textAlign: "right" },

    /* ── Treatment schedule ────────────────────────────────────────────── */
    visitBlock: { marginBottom: 20 },
    visitHeader: {
      flexDirection: isRtl ? "row-reverse" : "row",
      justifyContent: "space-between",
      alignItems: "center",
      backgroundColor: COLOR.navy,
      borderRadius: 5,
      paddingVertical: 8,
      paddingHorizontal: 12,
      marginBottom: 6,
    },
    visitLabel: { fontSize: 12.5, fontFamily: pdfFontFamily(locale, true), color: COLOR.white, letterSpacing: 0.5 },
    visitSubtotal: { fontSize: 11.5, color: "#C7D2DB" },
    tableHeader: {
      flexDirection: isRtl ? "row-reverse" : "row",
      paddingBottom: 6,
      marginBottom: 3,
      borderBottomWidth: 1,
      borderBottomColor: COLOR.navy,
    },
    tableRow: {
      flexDirection: isRtl ? "row-reverse" : "row",
      paddingVertical: 6,
      paddingHorizontal: 3,
      borderBottomWidth: 0.5,
      borderBottomColor: COLOR.hairline,
    },
    tableRowAlt: { backgroundColor: COLOR.enamel },
    // Widened from the old single-tooth-number column (10%) — this now holds
    // a formatted tooth-range string (e.g. "11-18, 21-28") that can run
    // considerably longer than one two-digit FDI number, especially for a
    // full-mouth procedure like Scale & Polish. The gutter (`paddingRight`/
    // `paddingLeft`) faces whichever column now sits next to it once
    // `tableHeader`/`tableRow` reverse for Arabic — with no gutter between
    // two adjacent, same-aligned text columns, a wrapped tooth-range's last
    // line could sit flush against the next column's first word (e.g. "45"
    // against "Implant") with nothing to read as a column break.
    colTeeth: {
      width: "35%",
      fontSize: 10.5,
      flexWrap: "wrap",
      paddingRight: isRtl ? 0 : 10,
      paddingLeft: isRtl ? 10 : 0,
      textAlign: isRtl ? "right" : "left",
    },
    colProcedure: {
      width: "40%",
      fontSize: 10.5,
      flexWrap: "wrap",
      paddingRight: isRtl ? 0 : 10,
      paddingLeft: isRtl ? 10 : 0,
      textAlign: isRtl ? "right" : "left",
    },
    colQty: { width: "10%", fontSize: 10.5, textAlign: "center" },
    // Renamed from `colPrice`: this is now a summed line total across every
    // tooth in the group, not one line item's unit price. Narrowed to 15% to
    // make room for `colTeeth`'s 22% -> 35% widening above — 35 + 40 + 10 + 15
    // still totals 100%. Deliberately still unconditionally right-aligned —
    // a money column reads naturally right-aligned in both directions.
    colTotal: { width: "15%", fontSize: 10.5, textAlign: "right", fontFamily: pdfFontFamily(locale, true) },
    headerCell: {
      fontFamily: pdfFontFamily(locale, true),
      fontSize: 9,
      textTransform: "uppercase",
      letterSpacing: 0.5,
      color: COLOR.muted,
    },

    /* ── Financial summary ────────────────────────────────────────────── */
    // `alignSelf: "flex-end"` stays unconditional — a bottom-right financial
    // total block is a convention this document keeps in both directions,
    // not an LTR-specific choice.
    summaryBlock: { marginTop: 22, alignSelf: "flex-end", width: "60%" },
    summaryRow: { flexDirection: isRtl ? "row-reverse" : "row", justifyContent: "space-between", paddingVertical: 4 },
    summaryLabel: { fontSize: 11, color: COLOR.muted, textAlign: isRtl ? "right" : "left" },
    summaryValue: { fontSize: 11, fontFamily: pdfFontFamily(locale, true) },
    exemptNote: { fontSize: 9, color: COLOR.muted, marginTop: 3, marginBottom: 3, textAlign: isRtl ? "right" : "left" },
    // A distinctly premium treatment for the plan's headline figure: the
    // richer `luxuryNavy` (vs. the table's plain `navy`) plus a `luxuryGold`
    // top edge visually "anchors" the total the way a closing line does on a
    // luxury invoice — bolder than a pale tint, which would read as less
    // final/confident for the one number this whole page builds up to.
    totalRow: {
      flexDirection: isRtl ? "row-reverse" : "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginTop: 10,
      paddingTop: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      backgroundColor: COLOR.luxuryNavy,
      borderRadius: 5,
      borderTopWidth: 2.5,
      borderTopColor: COLOR.luxuryGold,
    },
    totalLabel: {
      fontSize: 14,
      fontFamily: pdfFontFamily(locale, true),
      color: COLOR.white,
      letterSpacing: 1.5,
      textTransform: "uppercase",
      textAlign: isRtl ? "right" : "left",
    },
    totalValue: { fontSize: 22, fontFamily: pdfFontFamily(locale, true), color: COLOR.luxuryGold },

    /* ── Footer — same "site url above page number" column as
     * lib/pdf/MarketingSections.tsx's own `PageFooter` (this file has its own
     * separate copy of that component). ── */
    footerRight: { flexShrink: 0, alignItems: isRtl ? "flex-start" : "flex-end" },
    footerSite: { fontSize: 9, fontFamily: pdfFontFamily(locale, true), color: COLOR.gold, lineHeight: 1.4, marginBottom: 2 },
  });
}

interface OfferDocumentProps {
  clinicName: string;
  agentName: string;
  doctorName: string;
  /** A selected Doctor definition (Phase 1 CRM), resolved server-side from
   * `TreatmentAssignments.tsx`'s dropdown. When present, this — not the
   * plain `doctorName` string above — is what the cover page renders;
   * `doctorName` remains the fallback for a plan saved before this feature
   * existed, or one where no Doctor was selected. */
  doctor?: { fullName: string; title: string | null; specialty: string | null } | null;
  /** A selected Hospital definition — surfaced as an extra card on the
   * Patient Information page (below) when present; omitted entirely
   * otherwise, same as every other optional block in this document. */
  hospital?: { name: string; address: string | null } | null;
  /** A selected Bank Account definition — surfaced as a new block on the
   * Treatment Policy page (`TreatmentPolicyPage`, MarketingSections.tsx)
   * when present. */
  bankAccount?: { bankName: string; accountHolder: string; iban: string; swift: string | null; currency: string } | null;
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: PlanTooth[];
  media: PatientMediaItem[];
  validUntil?: string;
  generatedAt: string;
  /** Required, not optional — resolved once per PDF export (see both
   * app/api/offer/pdf/*.route.tsx handlers, via
   * lib/pdf/get-pdf-translator.ts's `getPdfTranslator(locale)`) and threaded
   * down as the single source every label in this tree reads from. There is
   * no default/fallback locale inside this component or any of its
   * children — omitting `t` is a TypeScript error, not a silent English
   * fallback, so a PDF can never render with only part of it translated. */
  t: PdfTranslator;
  /** The same resolved locale `t` was built from — needed alongside `t`
   * wherever a mixed Arabic+Latin line needs the row-reverse-sibling
   * treatment (lib/pdf/bidi.tsx), which a translator alone can't express. */
  locale: PdfLocale;
}

function PageFooter({
  clinicName,
  page,
  t,
  locale,
}: {
  clinicName: string;
  page: string;
  t: PdfTranslator;
  locale: PdfLocale;
}) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  return (
    <View style={s.footer} fixed>
      <FooterDisclaimer t={t} locale={locale} clinicName={clinicName} style={s.footerNote} />
      <View style={styles.footerRight}>
        <Text style={styles.footerSite}>{CLINIC_CONTACT.website}</Text>
        <FooterPageNumber page={page} locale={locale} style={s.footerPage} />
      </View>
    </View>
  );
}

// `fixed` repeats this on every physical page a single `<Page>` element
// flows onto (naturally, from overflow, or forced via `break`) — without it,
// only the first physical page would show a header once content spans more
// than one, e.g. the Treatment Schedule or the per-case gallery pages below.
function PageHeader({ clinicName, label, locale }: { clinicName: string; label: string; locale: PdfLocale }) {
  const s = getSharedStyles(locale);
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
  doctor,
  hospital,
  bankAccount,
  patient,
  currency,
  headlineDiscountPercent,
  visits,
  teeth,
  media,
  validUntil,
  generatedAt,
  t,
  locale,
}: OfferDocumentProps) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  const pricing = calculatePricing({ teeth, currency, headlineDiscountPercent });
  const sortedVisits = [...visits].sort((a, b) => a.visitNumber - b.visitNumber);
  const conditionRows = groupConditions(teeth, t);
  const patientName = `${patient.firstName} ${patient.lastName}`.trim();
  // A selected Doctor definition takes priority over the plain `doctorName`
  // string — its own `title` ("Dr.", "Prof. Dr.", ...) replaces the old
  // "starts with Dr.?" heuristic entirely, since it's a real, clinic-chosen
  // value rather than a guess against free text.
  const resolvedDoctorName = doctor ? doctor.fullName : doctorName;
  const resolvedDoctorPrefix = doctor
    ? doctor.title
      ? `${doctor.title} `
      : ""
    : doctorName.startsWith("Dr.")
      ? ""
      : t("cover.doctorPrefix");

  return (
    <Document title={t("documentTitle", { clinicName, patientName })}>
      {/* Page 1 — Cover */}
      <Page size="A4" style={s.coverPage}>
        <View style={styles.coverTop}>
          <Text style={styles.coverKicker}>{t("cover.kicker")}</Text>
        </View>

        <View style={styles.coverBody}>
          <Text style={styles.coverClinicName}>{clinicName}</Text>
          <View style={styles.coverRule} />
          <Text style={styles.coverSubtitle}>{t("cover.subtitle")}</Text>
        </View>

        <View style={styles.coverFooter}>
          <View style={styles.coverFooterRow}>
            <View>
              <Text style={styles.coverFooterLabel}>{t("cover.preparedFor")}</Text>
              <Text style={styles.coverPatientName}>{patientName || t("cover.valuedPatient")}</Text>
            </View>
            <View style={styles.coverFooterRight}>
              <Text style={styles.coverFooterLabel}>{t("cover.treatmentCoordinator")}</Text>
              <Text style={styles.coverPreparedBy}>{agentName}</Text>
              {resolvedDoctorName ? (
                <>
                  <Text style={[styles.coverFooterLabel, styles.coverFooterLabelSpaced]}>{t("cover.attendingDoctor")}</Text>
                  {/* "Dr. " (Arabic: "د. ") directly against a name is two
                      runs of different script with nothing holding their
                      order — proven in testing to reorder ("John Smith
                      د." instead of "د. John Smith") unless rendered as
                      separate siblings for Arabic specifically. */}
                  {locale === "ar" ? (
                    <View style={{ flexDirection: "row-reverse", flexWrap: "wrap" }}>
                      <Text style={styles.coverPreparedBy}>{resolvedDoctorPrefix}</Text>
                      <Text style={styles.coverPreparedBy}>{resolvedDoctorName}</Text>
                    </View>
                  ) : (
                    <Text style={styles.coverPreparedBy}>
                      {resolvedDoctorPrefix}
                      {resolvedDoctorName}
                    </Text>
                  )}
                  {doctor?.specialty ? <Text style={styles.coverDoctorSpecialty}>{doctor.specialty}</Text> : null}
                </>
              ) : null}
            </View>
          </View>
          {/* Unlike the doctor-name line above, this one never needs the
              row-reverse-sibling treatment for "ar": both the label and
              `generatedAt`/`validUntil` (formatted via formatPdfDate with
              Arabic month names, Western digits only per decision #4) are
              Arabic-primary strings, not a Latin run embedded in Arabic —
              plain concatenation lets Unicode bidi resolve it correctly on
              its own. Splitting it into row-reverse siblings anyway was
              confirmed (via an isolated render comparison) to actively
              corrupt this line: the trailing space in the label's own Text
              node collapsed at the sibling boundary, and the date value's
              own internal digit order got reordered. */}
          <Text style={styles.coverDate}>
            {t("cover.generatedLabel")} {generatedAt}
            {validUntil ? ` · ${t("cover.validUntilLabel")} ${validUntil}` : ""}
          </Text>
        </View>
      </Page>

      {/* Page 2 — Patient information: a wrapping grid of soft "cards"
          rather than a plain list — react-pdf has no CSS grid, so this is
          plain flexbox with flexWrap. */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label={t("patientInfo.pageHeader")} locale={locale} />
        <Text style={s.sectionTitle}>{t("patientDetails")}</Text>
        <View style={styles.patientTitleRule} />

        <View style={styles.infoGrid}>
          {(
            [
              [t("patientInfo.caseId"), patient.caseId || "—"],
              [t("patientInfo.fullName"), patientName || "—"],
              [t("age"), patient.age ? String(patient.age) : "—"],
              [t("gender"), patient.gender ? t(`genderLabels.${patient.gender}`) : "—"],
              [t("country"), patient.countryOfResidence || "—"],
              [t("patientInfo.email"), patient.email || "—"],
              [t("patientInfo.phone"), patient.phone || "—"],
              // A selected Hospital definition adds an 8th card — omitted
              // entirely (not a blank "—" card) when none was selected,
              // same convention as every other optional block here.
              ...(hospital
                ? ([[t("patientInfo.hospital"), hospital.address ? `${hospital.name} — ${hospital.address}` : hospital.name]] as const)
                : []),
            ] as const
          ).map(([label, value]) => (
            <View key={label} style={styles.infoCard}>
              <Text style={styles.infoLabel}>{label}</Text>
              <Text style={styles.infoValue}>{value}</Text>
            </View>
          ))}
        </View>

        <PageFooter clinicName={clinicName} page={t("patientInfo.footer")} t={t} locale={locale} />
      </Page>

      {/* Page 3 — Patient records & X-rays (omitted entirely if none uploaded) */}
      <PatientRecordsPage clinicName={clinicName} media={media} t={t} locale={locale} />

      {/* Page 4 — Clinical assessment: Current Clinical Condition, on its
          own page (was previously combined with the Proposed Treatment Plan
          chart below) so `CHART_WIDTH` can render each odontogram much
          larger without the two competing for the same page's height. */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label={t("clinicalAssessment.pageHeader")} locale={locale} />
        <Text style={s.sectionTitle}>{t("clinicalAssessment.currentConditionTitle")}</Text>
        <Text style={styles.chartCaption}>{t("clinicalAssessment.currentConditionCaption")}</Text>
        <View style={styles.chartRow}>
          <ChartPdf teeth={teeth} viewType="pre" width={CHART_WIDTH} t={t} locale={locale} />
        </View>

        {/* Detailed breakdown of the chart above — the chart's own legend
            (lib/pdf/ChartPdf.tsx) stays untouched (a quick visual key); this
            table is the granular, per-tooth record underneath it. A tooth
            with several simultaneous findings legitimately appears in more
            than one row (see groupConditions' own doc comment). */}
        {conditionRows.length > 0 ? (
          <View style={styles.conditionsBlock} wrap={false}>
            <Text style={styles.conditionsTitle}>{t("clinicalAssessment.findingsSummaryTitle")}</Text>
            <View style={styles.conditionsHeaderRow}>
              <Text style={[styles.condFindingCol, styles.conditionsHeaderCell]}>{t("clinicalAssessment.colFinding")}</Text>
              <Text style={[styles.condTeethCol, styles.conditionsHeaderCell]}>{t("clinicalAssessment.colTeethAffected")}</Text>
              <Text style={[styles.condCountCol, styles.conditionsHeaderCell]}>{t("clinicalAssessment.colCount")}</Text>
            </View>
            {conditionRows.map((row, i) => (
              <View
                key={row.key}
                style={[styles.conditionsRow, i % 2 === 1 ? styles.conditionsRowAlt : undefined]}
              >
                <Text style={styles.condFindingCol}>{row.label}</Text>
                <Text style={styles.condTeethCol}>{row.teethLabel}</Text>
                <Text style={styles.condCountCol}>{row.quantity}x</Text>
              </View>
            ))}
          </View>
        ) : null}

        <PageFooter clinicName={clinicName} page={t("clinicalAssessment.footerCurrent")} t={t} locale={locale} />
      </Page>

      {/* Page 5 — Clinical assessment: Proposed Treatment Plan, its own page
          for the same reason as above. */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label={t("clinicalAssessment.pageHeader")} locale={locale} />
        <Text style={s.sectionTitle}>{t("clinicalAssessment.proposedPlanTitle")}</Text>
        <Text style={styles.chartCaption}>{t("clinicalAssessment.proposedPlanCaption")}</Text>
        <View style={styles.chartRow}>
          <ChartPdf teeth={teeth} viewType="plan" width={CHART_WIDTH} t={t} locale={locale} />
        </View>

        <PageFooter clinicName={clinicName} page={t("clinicalAssessment.footerPlan")} t={t} locale={locale} />
      </Page>

      {/* Page 6 — Treatment schedule & financial summary */}
      <Page size="A4" style={s.contentPage}>
        <PageHeader clinicName={clinicName} label={t("schedule.pageHeader")} locale={locale} />
        <Text style={s.sectionTitle}>{t("treatmentPlan")}</Text>
        {sortedVisits.map((visit) => {
          const lineItems: ProcedureLineItem[] = teeth.flatMap((tooth) =>
            tooth.procedures
              .filter((p) => p.visitNumber === visit.visitNumber)
              .map((p) => ({ ...p, fdiNumber: tooth.fdiNumber })),
          );
          if (lineItems.length === 0) return null;
          const visitTotalMinor = lineItems.reduce((sum, i) => sum + i.unitPriceMinor * i.quantity, 0);
          const groupedRows = groupProcedureLineItems(lineItems, t);

          return (
            <View key={visit.visitNumber} style={styles.visitBlock} wrap={false}>
              <View style={styles.visitHeader}>
                <Text style={styles.visitLabel}>{t("schedule.visitLabel", { number: visit.visitNumber })}</Text>
                <Text style={styles.visitSubtotal}>{formatMinor(visitTotalMinor, currency)}</Text>
              </View>
              <View style={styles.tableHeader}>
                <Text style={[styles.colTeeth, styles.headerCell]}>{t("schedule.colTeeth")}</Text>
                <Text style={[styles.colProcedure, styles.headerCell]}>{t("schedule.colProcedure")}</Text>
                <Text style={[styles.colQty, styles.headerCell]}>{t("schedule.colQty")}</Text>
                <Text style={[styles.colTotal, styles.headerCell]}>{t("schedule.colTotal")}</Text>
              </View>
              {groupedRows.map((row, i) => (
                <View key={row.key} style={[styles.tableRow, i % 2 === 1 ? styles.tableRowAlt : undefined]}>
                  <Text style={styles.colTeeth}>{row.teethLabel}</Text>
                  {/* An Arabic arch title directly against a possibly-Latin
                      staff-typed description is exactly the mixed-run case
                      proven to reorder under bidi resolution — rendered as
                      two row-reverse siblings for Arabic only; "en"/"tr"
                      keep the single pre-joined `row.label` string
                      unchanged (see lib/treatment-schedule.ts's own note on
                      why `label` still exists in that exact shape). */}
                  {locale === "ar" ? (
                    <View style={[styles.colProcedure, { flexDirection: "row-reverse", flexWrap: "wrap" }]}>
                      <Text>{row.archLabel}</Text>
                      <Text> - </Text>
                      <Text>{row.procedureDisplayLabel}</Text>
                    </View>
                  ) : (
                    <Text style={styles.colProcedure}>{row.label}</Text>
                  )}
                  <Text style={styles.colQty}>{row.quantity}</Text>
                  <Text style={styles.colTotal}>{formatMinor(row.totalMinor, currency)}</Text>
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
            <Text style={styles.summaryLabel}>{t("schedule.subtotal")}</Text>
            <Text style={styles.summaryValue}>{formatMinor(pricing.subtotalMinor, currency)}</Text>
          </View>
          {headlineDiscountPercent > 0 ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>{t("schedule.appliedDiscount", { percent: headlineDiscountPercent })}</Text>
              <Text style={styles.summaryValue}>
                −{formatMinor(pricing.effectiveDiscountMinor, currency)}
              </Text>
            </View>
          ) : null}
          {pricing.effectiveDiscountMinor < pricing.headlineDiscountMinor ? (
            <Text style={styles.exemptNote}>{t("schedule.exemptNote")}</Text>
          ) : null}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{t("totalCost")}</Text>
            <Text style={styles.totalValue}>{formatMinor(pricing.totalMinor, currency)}</Text>
          </View>
        </View>

        <PageFooter clinicName={clinicName} page={t("schedule.footer")} t={t} locale={locale} />
      </Page>

      {/* Page 7 — Case gallery (2-3 cases per page, flowing naturally) */}
      <BeforeAfterPage clinicName={clinicName} t={t} locale={locale} />

      {/* Page 8 — Accommodation */}
      <AccommodationPage clinicName={clinicName} t={t} locale={locale} />

      {/* Page 9 — Treatment details & payment policy (unified — was
          previously two separate pages) */}
      <TreatmentPolicyPage clinicName={clinicName} bankAccount={bankAccount} t={t} locale={locale} />

      {/* Page 10 — Our Dental Treatments catalog */}
      <TreatmentsCatalogPage clinicName={clinicName} t={t} locale={locale} />

      {/* Page 11 — Back cover: About the clinic. `address` is left unset
          until clinic contact details are wired up from the database. */}
      <AboutClinicPage clinicName={clinicName} phone={CLINIC_CONTACT.phone} email={CLINIC_CONTACT.email} t={t} locale={locale} />
    </Document>
  );
}
