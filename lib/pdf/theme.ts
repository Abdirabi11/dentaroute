import path from "node:path";
import { Font, StyleSheet } from "@react-pdf/renderer";
import type { PdfLocale } from "./resolve-locale";

// Registered from `lib/pdf/fonts/` (not `public/`) with an absolute
// filesystem path — Vercel's serverless functions don't reliably ship
// `public/` alongside a function's own bundle, but `next.config.ts`'s
// `outputFileTracingIncludes` explicitly bundles this directory with both
// PDF routes, so it's guaranteed to be present next to this module at
// runtime. Noto Sans (not Helvetica, the previous default) has full glyph
// coverage for Turkish (ç ğ ı İ ö ş ü) — the built-in PDF standard fonts
// don't.
//
// The Arabic family is Cairo, not Noto Sans Arabic — deliberately. Noto Sans
// Arabic was the first choice (matches the Noto Sans Latin family used
// everywhere else) and its letter shaping proved correct in an isolated
// test, but real-app testing surfaced a severe, upstream bug: fontkit (the
// font engine @react-pdf/renderer embeds) decomposes every hamza-carrying
// letter (أ إ ؤ ئ) into a base+mark glyph pair via the font's own `ccmp`
// GSUB table, and in some (not all — confirmed inconsistent, seemingly
// context-dependent) cases drops or mispositions the base glyph, rendering
// only a floating hamza mark with no letter underneath. Reproduced in
// complete isolation (bare fontkit calls, no app code involved), confirmed
// present in both the installed @react-pdf/renderer 4.7.0 and the latest
// 4.9.0, and confirmed specific to Noto Sans Arabic's glyph engineering —
// Cairo (also SIL OFL licensed, also a Google Font, also has full Latin
// coverage so mixed Arabic/Latin/number lines still work) renders every
// hamza form and every mixed-content test correctly. Hamza letters are far
// too common in real Modern Standard Arabic (استشارة, إقامة, أسنان...) for
// this to be an acceptable risk, so the whole Arabic family was swapped
// rather than patched around.
//
// `pdfFontFamily()` below is what actually chooses the right family per
// render. Only Regular + Bold are registered for each — no italic/oblique
// style is used anywhere in lib/pdf/*.
const FONTS_DIR = path.join(process.cwd(), "lib", "pdf", "fonts");

Font.register({
  family: "Noto Sans",
  src: path.join(FONTS_DIR, "NotoSans-Regular.ttf"),
});
Font.register({
  family: "Noto Sans Bold",
  src: path.join(FONTS_DIR, "NotoSans-Bold.ttf"),
});
Font.register({
  family: "Cairo",
  src: path.join(FONTS_DIR, "Cairo-Regular.ttf"),
});
Font.register({
  family: "Cairo Bold",
  src: path.join(FONTS_DIR, "Cairo-Bold.ttf"),
});

/**
 * The one place that decides which registered font family a given PDF
 * actually uses. Every style declaration in lib/pdf/*.tsx that used to
 * hardcode `"Noto Sans"`/`"Noto Sans Bold"` calls this instead, with the
 * `locale` that component already receives as a required prop — so an
 * Arabic PDF's text is never silently handed a font that can't shape it.
 */
export function pdfFontFamily(locale: PdfLocale, bold = false): string {
  if (locale === "ar") return bold ? "Cairo Bold" : "Cairo";
  return bold ? "Noto Sans Bold" : "Noto Sans";
}

/** Luxury dental-tourism palette. Used consistently across every PDF page.
 * Locale-independent — colors don't change per language. */
export const COLOR = {
  navy: "#0B1220",
  slate: "#47566B",
  enamel: "#F7F8F7",
  dentin: "#E8E1D6",
  hairline: "#DDE3EA",
  teal: "#0F8B8D",
  tealDark: "#0B6B6D",
  gold: "#B08428",
  white: "#FFFFFF",
  muted: "#8A94A6",
  // Deliberately distinct from `navy`/`gold` above rather than replacing
  // them outright — those two are still used for smaller, high-frequency
  // accents (chart legends, table rules) where this richer/deeper pairing
  // would be too heavy. These three are reserved for the "brochure" reads
  // of the document: the cover page, major section headers, and the
  // premium accent touches called out on the VIP/Accommodation and
  // Treatment Schedule pages.
  luxuryNavy: "#0B162C",
  luxuryGold: "#D4AF37",
  offWhite: "#F8F9FA",
  // The content pages' own background — a warm ivory/pearl tone, deliberately
  // distinct from `offWhite`/`enamel` above (still used, unchanged, for table
  // zebra-striping and card fills): those elements need to visibly sit *on
  // top of* the page, and would lose their contrast entirely if the page
  // itself matched them exactly.
  pageBg: "#FBF9F6",
} as const;

/**
 * The shared style tree every PDF page/component pulls from — was a plain
 * `StyleSheet.create(...)` constant; now a function of `locale` purely
 * because `fontFamily` has to be. Called once per component render (every
 * consumer already receives `locale` as a required prop), not per
 * `<Text>`, so this is one extra `StyleSheet.create()` call per component
 * instance, not per glyph.
 */
export function getSharedStyles(locale: PdfLocale) {
  const isRtl = locale === "ar";
  return StyleSheet.create({
    page: {
      backgroundColor: COLOR.pageBg,
      color: COLOR.navy,
      fontFamily: pdfFontFamily(locale),
      fontSize: 12,
    },
    coverPage: {
      backgroundColor: COLOR.luxuryNavy,
      color: COLOR.white,
      fontFamily: pdfFontFamily(locale),
      paddingHorizontal: 56,
      paddingVertical: 64,
      justifyContent: "space-between",
    },
    contentPage: {
      backgroundColor: COLOR.pageBg,
      color: COLOR.navy,
      fontFamily: pdfFontFamily(locale),
      fontSize: 12,
      paddingTop: 50,
      paddingBottom: 64,
      paddingHorizontal: 50,
    },
    pageHeader: {
      flexDirection: isRtl ? "row-reverse" : "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 28,
      paddingBottom: 16,
      borderBottomWidth: 1,
      borderBottomColor: COLOR.hairline,
    },
    pageHeaderClinic: { fontSize: 12, fontFamily: pdfFontFamily(locale, true), color: COLOR.luxuryNavy },
    pageHeaderLabel: {
      fontSize: 10,
      color: COLOR.luxuryGold,
      textTransform: "uppercase",
      letterSpacing: 1.5,
    },
    // Every major section header in the document (Patient Details, Dental
    // Chart, Treatment Schedule, VIP Package Inclusions, Accommodation,
    // Diagnostic Imaging) shares this one style — `luxuryNavy` and the wider
    // `letterSpacing` (1 -> 2) apply everywhere at once from here.
    sectionTitle: {
      fontSize: 18,
      fontFamily: pdfFontFamily(locale, true),
      color: COLOR.luxuryNavy,
      textTransform: "uppercase",
      letterSpacing: 2,
      marginBottom: 16,
      textAlign: isRtl ? "right" : "left",
    },
    card: {
      borderWidth: 1,
      borderColor: COLOR.hairline,
      borderRadius: 8,
      padding: 16,
      backgroundColor: COLOR.enamel,
    },
    footer: {
      position: "absolute",
      bottom: 36,
      left: 50,
      right: 50,
      flexDirection: isRtl ? "row-reverse" : "row",
      flexWrap: "wrap",
      alignItems: isRtl ? "flex-end" : "flex-start",
      justifyContent: "space-between",
      fontSize: 9,
      lineHeight: 1.4,
      color: COLOR.muted,
      paddingTop: 10,
      paddingBottom: 6,
      borderTopWidth: 0.5,
      borderTopColor: COLOR.hairline,
    },
    // The disclaimer sentence is long enough at 9pt to overrun the page's
    // usable width on its own — `flexShrink`/`flexBasis` let it wrap onto a
    // second line inside its own column instead of overlapping the
    // page-number Text next to it, which stays a fixed, un-shrinking width.
    // The gutter (`paddingRight`/`paddingLeft`) faces whichever side the
    // page-number block actually sits on now that `footer` reverses for
    // Arabic — always the side opposite this note, never a fixed edge.
    footerNote: {
      flexShrink: 1,
      flexBasis: "70%",
      flexWrap: "wrap",
      lineHeight: 1.4,
      paddingRight: isRtl ? 0 : 12,
      paddingLeft: isRtl ? 12 : 0,
      textAlign: isRtl ? "right" : "left",
    },
    footerPage: {
      flexShrink: 0,
      lineHeight: 1.4,
      textAlign: isRtl ? "left" : "right",
    },
  });
}
