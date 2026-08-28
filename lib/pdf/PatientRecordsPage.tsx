import { Image as PdfImage, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { COLOR, s } from "@/lib/pdf/theme";
import type { PatientMediaItem } from "@/lib/types";

interface PatientRecordsPageProps {
  clinicName: string;
  media: PatientMediaItem[];
}

const KIND_LABEL: Record<PatientMediaItem["kind"], string> = {
  XRAY: "X-ray / scan",
  PHOTO: "Photograph",
};

const styles = StyleSheet.create({
  // 2-column card grid. `gap` (not the old `width: "48%"` + `marginRight:
  // "4%"` pairing) is what actually fixes the "renders as a vertical list"
  // bug: 48% + 4% margin is 52% per item, so two items together needed 104%
  // of the row's width and the second one was always forced onto its own
  // line — a real layout math bug, not just a stylistic choice.
  mediaGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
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
  },
  mediaCaption: { fontSize: 10, color: COLOR.navy, fontFamily: "Helvetica-Bold" },
});

/**
 * Skipped entirely when there's nothing to show — a blank "Patient Records"
 * page would just be noise between Patient Information and the chart.
 */
export function PatientRecordsPage({ clinicName, media }: PatientRecordsPageProps) {
  if (media.length === 0) return null;

  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>Patient Records &amp; X-Rays</Text>
      </View>
      <Text style={s.sectionTitle}>Diagnostic Imaging</Text>

      <View style={styles.mediaGrid}>
        {media.map((item) => (
          <View key={item.id} style={styles.mediaCard} wrap={false}>
            <View style={styles.mediaImageFrame}>
              <PdfImage src={item.dataUrl} style={styles.mediaImage} />
            </View>
            <Text style={styles.mediaKindLabel}>{KIND_LABEL[item.kind]}</Text>
            {item.caption ? <Text style={styles.mediaCaption}>{item.caption}</Text> : null}
          </View>
        ))}
      </View>

      <View style={s.footer} fixed>
        <Text style={s.footerNote}>
          {clinicName} · This treatment plan is an estimate based on the information provided and is subject to
          confirmation following in-person clinical examination.
        </Text>
        <Text style={s.footerPage} render={({ pageNumber, totalPages }) => `Patient records · ${pageNumber} / ${totalPages}`} />
      </View>
    </Page>
  );
}
