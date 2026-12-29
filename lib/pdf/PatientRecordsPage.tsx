import { Image as PdfImage, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { CLINIC_CONTACT } from "@/lib/pdf/clinic-contact";
import { COLOR, getSharedStyles, pdfFontFamily } from "@/lib/pdf/theme";
import type { PatientMediaItem } from "@/lib/types";
import type { PdfTranslator } from "@/lib/pdf/get-pdf-translator";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";
import { FooterDisclaimer, FooterPageNumber } from "@/lib/pdf/bidi";

interface PatientRecordsPageProps {
  clinicName: string;
  media: PatientMediaItem[];
  /** Required — see get-pdf-translator.ts: no locale-agnostic default for
   * this page's labels. */
  t: PdfTranslator;
  locale: PdfLocale;
}

// Was a plain `StyleSheet.create(...)` constant; now a function of `locale`
// for the same reason lib/pdf/theme.ts's `getSharedStyles` is.
function getStyles(locale: PdfLocale) {
  const isRtl = locale === "ar";
  return StyleSheet.create({
    // 2-column card grid. `gap` (not the old `width: "48%"` + `marginRight:
    // "4%"` pairing) is what actually fixes the "renders as a vertical list"
    // bug: 48% + 4% margin is 52% per item, so two items together needed 104%
    // of the row's width and the second one was always forced onto its own
    // line — a real layout math bug, not just a stylistic choice. Reversed
    // for Arabic so the first record reads top-right, not top-left.
    mediaGrid: { flexDirection: isRtl ? "row-reverse" : "row", flexWrap: "wrap", gap: 10 },
    mediaCard: {
      width: "48%",
      backgroundColor: "#f8fafc",
      borderRadius: 6,
      padding: 12,
      marginBottom: 10,
    },
    mediaImageFrame: {
      borderRadius: 10,
      borderWidth: 1,
      borderColor: COLOR.hairline,
      overflow: "hidden",
      height: 210,
    },
    mediaImage: { width: "100%", height: "100%", objectFit: "cover" },
    mediaKindLabel: {
      fontSize: 9,
      color: COLOR.gold,
      marginTop: 10,
      marginBottom: 2,
      textTransform: "uppercase",
      letterSpacing: 1,
      textAlign: isRtl ? "right" : "left",
    },
    mediaCaption: { fontSize: 10, color: COLOR.navy, fontFamily: pdfFontFamily(locale, true), textAlign: isRtl ? "right" : "left" },

    // Same "site url above page number" footer column as the PageFooter
    // copies in lib/pdf/OfferDocument.tsx and lib/pdf/MarketingSections.tsx.
    footerRight: { flexShrink: 0, alignItems: isRtl ? "flex-start" : "flex-end" },
    footerSite: { fontSize: 9, fontFamily: pdfFontFamily(locale, true), color: COLOR.gold, lineHeight: 1.4, marginBottom: 2 },
  });
}

/**
 * Skipped entirely when there's nothing to show — a blank "Patient Records"
 * page would just be noise between Patient Information and the chart.
 */
export function PatientRecordsPage({ clinicName, media, t, locale }: PatientRecordsPageProps) {
  if (media.length === 0) return null;

  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  const footerLabel = t("records.footer");

  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>{t("records.pageHeader")}</Text>
      </View>
      <Text style={s.sectionTitle}>{t("records.sectionTitle")}</Text>

      <View style={styles.mediaGrid}>
        {media.map((item) => (
          <View key={item.id} style={styles.mediaCard} wrap={false}>
            <View style={styles.mediaImageFrame}>
              <PdfImage src={item.dataUrl} style={styles.mediaImage} />
            </View>
            <Text style={styles.mediaKindLabel}>{t(`mediaKind.${item.kind}`)}</Text>
            {item.caption ? <Text style={styles.mediaCaption}>{item.caption}</Text> : null}
          </View>
        ))}
      </View>

      <View style={s.footer} fixed>
        <FooterDisclaimer t={t} locale={locale} clinicName={clinicName} style={s.footerNote} />
        <View style={styles.footerRight}>
          <Text style={styles.footerSite}>{CLINIC_CONTACT.website}</Text>
          <FooterPageNumber page={footerLabel} locale={locale} style={s.footerPage} />
        </View>
      </View>
    </Page>
  );
}
