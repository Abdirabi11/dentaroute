import { Image as PdfImage, Page, Text, View } from "@react-pdf/renderer";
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

      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {media.map((item) => (
          <View
            key={item.id}
            style={{
              width: "48%",
              marginRight: "4%",
              marginBottom: 24,
            }}
            wrap={false}
          >
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: COLOR.hairline,
                overflow: "hidden",
                height: 240,
              }}
            >
              <PdfImage src={item.dataUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </View>
            <Text style={{ fontSize: 9, color: COLOR.muted, marginTop: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>
              {KIND_LABEL[item.kind]}
            </Text>
            {item.caption ? (
              <Text style={{ fontSize: 11, color: COLOR.navy, fontFamily: "Helvetica-Bold" }}>{item.caption}</Text>
            ) : null}
          </View>
        ))}
      </View>

      <View style={s.footer} fixed>
        <Text>{clinicName} · This treatment plan is an estimate and may change following clinical review.</Text>
        <Text render={({ pageNumber, totalPages }) => `Patient records · ${pageNumber} / ${totalPages}`} />
      </View>
    </Page>
  );
}
