import { Text, View } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import type { PdfTranslator } from "./get-pdf-translator";
import type { PdfLocale } from "./resolve-locale";

/**
 * Every page footer's disclaimer sentence mixes a Latin clinic name with
 * translated body text. For "en"/"tr" this is exactly what it was before —
 * one `t()` call with `{clinicName}` interpolated inline, rendered as a
 * single `<Text>`. For "ar", the clinic name is rendered as its own
 * sibling `<Text>` instead of being interpolated into the Arabic string:
 * proven in the Arabic-PDF investigation that concatenating a Latin run
 * into one bidi-resolved string can reorder it relative to the Arabic
 * text around it (e.g. a phone number's groups reversing), while two
 * `flexDirection: "row-reverse"` siblings render correctly. `ar.json`'s
 * `footerDisclaimer` value is deliberately just the Arabic sentence, with
 * no `{clinicName}` token — composing it here, not in the translation, is
 * what makes the split possible.
 */
export function FooterDisclaimer({
  t,
  locale,
  clinicName,
  style,
}: {
  t: PdfTranslator;
  locale: PdfLocale;
  clinicName: string;
  style?: Style;
}) {
  if (locale !== "ar") {
    return <Text style={style}>{t("footerDisclaimer", { clinicName })}</Text>;
  }
  return (
    <View style={[{ flexDirection: "row-reverse", flexWrap: "wrap" }, style]}>
      <Text>{clinicName}</Text>
      <Text> · {t("footerDisclaimer")}</Text>
    </View>
  );
}

/**
 * The footer's "{page name} · {pageNumber} / {totalPages}" line — same
 * mixing risk as `FooterDisclaimer` (a translated page name next to Western
 * numerals `react-pdf`'s `render` prop only resolves at draw time). Split
 * into 3 always-separate `<Text>` siblings for every locale (not just
 * "ar") specifically so the "en"/"tr" visual output stays byte-for-byte
 * identical to the single-Text-with-template-literal version this
 * replaces — three siblings in a plain `row` produce the exact same
 * left-to-right order the old template literal did.
 */
export function FooterPageNumber({
  page,
  locale,
  style,
}: {
  page: string;
  locale: PdfLocale;
  style?: Style;
}) {
  return (
    <View style={[{ flexDirection: locale === "ar" ? "row-reverse" : "row", flexShrink: 0 }, style]}>
      <Text>{page}</Text>
      <Text> · </Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  );
}
