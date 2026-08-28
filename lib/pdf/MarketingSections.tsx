import { Image as PdfImage, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { publicImagePath } from "@/lib/pdf/assets";
import { COLOR, s } from "@/lib/pdf/theme";
import { BEFORE_AFTER_CASES, HOTEL_IMAGES, inclusions } from "@/lib/marketing-content";

const styles = StyleSheet.create({
  caseBlock: { marginBottom: 28 },
  caseTitle: { fontSize: 15, fontFamily: "Helvetica-Bold", color: COLOR.navy },
  caseBody: { fontSize: 10, color: COLOR.muted, marginTop: 3, marginBottom: 10 },
  caseImages: { flexDirection: "row", gap: 16 },
  caseImageCol: { flex: 1 },
  caseImageLabelBefore: { fontSize: 8.5, color: COLOR.muted, textTransform: "uppercase", letterSpacing: 1, marginBottom: 5 },
  caseImageLabelAfter: { fontSize: 8.5, color: COLOR.gold, textTransform: "uppercase", letterSpacing: 1, marginBottom: 5 },
  caseImage: { width: "100%", height: 210, borderRadius: 14 },

  vipBullet: { flexDirection: "row", gap: 10, marginBottom: 12 },
  vipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLOR.gold, marginTop: 4 },
  vipTitle: { fontSize: 12, fontFamily: "Helvetica-Bold", color: COLOR.navy },
  vipBody: { fontSize: 10.5, color: COLOR.muted, marginTop: 2 },
  hotelHero: { width: "100%", height: 280, borderRadius: 16, marginBottom: 16 },
  // `flex: 1` on a react-pdf `<Image>` doesn't reliably stretch it to fill
  // the row — without an explicit width it falls back to a small intrinsic
  // size, which is why the second/third photos rendered too small. Explicit
  // percentage widths (the same pattern PatientRecordsPage.tsx already uses
  // for its 2-up image grid) size every thumbnail the same, deliberately,
  // rather than leaving it to flex-grow.
  hotelRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  hotelThumb: { width: "48%", height: 210, borderRadius: 16 },
});

function PdfImageSlot({ relPath, style }: { relPath: string; style: Record<string, unknown> }) {
  const absPath = publicImagePath(relPath);
  if (!absPath) {
    return (
      <View
        style={{
          ...style,
          backgroundColor: COLOR.enamel,
          borderWidth: 1,
          borderColor: COLOR.hairline,
          borderStyle: "dashed",
        }}
      />
    );
  }
  return <PdfImage src={absPath} style={{ ...style, objectFit: "cover" }} />;
}

function PageFooter({ clinicName, page }: { clinicName: string; page: string }) {
  return (
    <View style={s.footer} fixed>
      <Text style={s.footerNote}>
        {clinicName} · This treatment plan is an estimate based on the information provided and is subject to
        confirmation following in-person clinical examination.
      </Text>
      <Text style={s.footerPage} render={({ pageNumber, totalPages }) => `${page} · ${pageNumber} / ${totalPages}`} />
    </View>
  );
}

/**
 * Cases flow naturally, 2-3 per page depending on how much room is left —
 * no forced `break` per case. Each case block is `wrap={false}` so an
 * individual before/after pair never splits mid-image across a page
 * boundary, but nothing forces a case onto a fresh page it doesn't need.
 */
export function BeforeAfterPage({ clinicName }: { clinicName: string }) {
  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>Case Gallery</Text>
      </View>

      {BEFORE_AFTER_CASES.map((c) => (
        <View key={c.title} style={styles.caseBlock} wrap={false}>
          <Text style={styles.caseTitle}>{c.title}</Text>
          <Text style={styles.caseBody}>{c.body}</Text>
          <View style={styles.caseImages}>
            <View style={styles.caseImageCol}>
              <Text style={styles.caseImageLabelBefore}>Before</Text>
              <PdfImageSlot relPath={c.before} style={styles.caseImage} />
            </View>
            <View style={styles.caseImageCol}>
              <Text style={styles.caseImageLabelAfter}>After</Text>
              <PdfImageSlot relPath={c.after} style={styles.caseImage} />
            </View>
          </View>
        </View>
      ))}

      <PageFooter clinicName={clinicName} page="Case gallery" />
    </Page>
  );
}

export function VipPackagePage({ clinicName }: { clinicName: string }) {
  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>VIP Package &amp; Accommodation</Text>
      </View>
      <Text style={s.sectionTitle}>VIP Package Inclusions</Text>

      {inclusions.map((i) => (
        <View key={i.title} style={styles.vipBullet} wrap={false}>
          <View style={styles.vipDot} />
          <View style={{ flex: 1 }}>
            <Text style={styles.vipTitle}>{i.title}</Text>
            <Text style={styles.vipBody}>{i.body}</Text>
          </View>
        </View>
      ))}

      <Text style={[s.sectionTitle, { marginTop: 24 }]}>Accommodation</Text>
      <PdfImageSlot relPath={HOTEL_IMAGES[0]} style={styles.hotelHero} />
      <View style={styles.hotelRow}>
        {HOTEL_IMAGES.slice(1).map((relPath) => (
          <PdfImageSlot key={relPath} relPath={relPath} style={styles.hotelThumb} />
        ))}
      </View>

      <PageFooter clinicName={clinicName} page="VIP package & accommodation" />
    </Page>
  );
}
