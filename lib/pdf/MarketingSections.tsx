import { Image as PdfImage, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { publicImagePath } from "@/lib/pdf/assets";
import { CLINIC_CONTACT } from "@/lib/pdf/clinic-contact";
import { COLOR, getSharedStyles, pdfFontFamily } from "@/lib/pdf/theme";
import type { PdfTranslator } from "@/lib/pdf/get-pdf-translator";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";
import { FooterDisclaimer, FooterPageNumber } from "@/lib/pdf/bidi";
import {
  BEFORE_AFTER_CASES,
  HOTEL_IMAGES,
  PAYMENT_POLICY_IDS,
  SERVICE_DETAILS_IDS,
  TREATMENT_CATALOG_IDS,
} from "@/lib/marketing-content";

// Was a plain `StyleSheet.create(...)` constant; now a function of `locale`
// for the same reason lib/pdf/theme.ts's `getSharedStyles` and
// lib/pdf/OfferDocument.tsx's `getStyles` are — every hardcoded
// `"Noto Sans Bold"` below has to resolve to the Arabic bold family instead
// when `locale === "ar"`.
function getStyles(locale: PdfLocale) {
  const isRtl = locale === "ar";
  return StyleSheet.create({
  // The footer's right-hand column now stacks two lines (site url, then
  // page number) instead of `s.footerPage`'s single Text — wrapped in its
  // own `flexShrink: 0` View so it keeps the same fixed, un-shrinking
  // width `s.footerNote`'s sibling `flexBasis: "70%"` was written against.
  footerRight: { flexShrink: 0, alignItems: isRtl ? "flex-start" : "flex-end" },
  footerSite: { fontSize: 9, fontFamily: pdfFontFamily(locale, true), color: COLOR.gold, lineHeight: 1.4, marginBottom: 2 },

  caseBlock: { marginBottom: 28 },
  caseTitle: { fontSize: 15, fontFamily: pdfFontFamily(locale, true), color: COLOR.navy, textAlign: isRtl ? "right" : "left" },
  caseBody: { fontSize: 10, color: COLOR.muted, marginTop: 3, marginBottom: 10, textAlign: isRtl ? "right" : "left" },
  // "Before" reads first, chronologically — flipped to `row-reverse` for
  // Arabic so it's the rightmost (first-read) image, "after" the leftmost,
  // matching RTL reading order instead of leaving the pair in LTR order.
  caseImages: { flexDirection: isRtl ? "row-reverse" : "row", gap: 16 },
  caseImageCol: { flex: 1 },
  caseImageLabelBefore: {
    fontSize: 8.5,
    color: COLOR.muted,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 5,
    textAlign: isRtl ? "right" : "left",
  },
  caseImageLabelAfter: {
    fontSize: 8.5,
    color: COLOR.gold,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 5,
    textAlign: isRtl ? "right" : "left",
  },
  caseImage: { width: "100%", height: 210, borderRadius: 14 },

  // The Accommodation section's *only* image block — every one of
  // `HOTEL_IMAGES`'s 3 distinct photos appears here exactly once, in the
  // same "one large featured hero + a grid underneath" shape as the web
  // builder's own "Five-Star Stay" gallery (components/offer/
  // MarketingBlocks.tsx's `AccommodationGallery`), rather than 3
  // equal-sized cards in a row — a large hero photo reads as more premium
  // and gives the PDF and the web screen the same visual language.
  accommodationHero: { width: "100%", height: 220, borderRadius: 12, marginBottom: 16 },
  accommodationGrid: { flexDirection: "row", gap: 16 },
  accommodationGridImage: { width: "48%", height: 220, borderRadius: 12 },

  // Shared "accent chip + heading" treatment for section titles on this and
  // the Treatment Details page — a small luxuryGold bar to the left of the
  // (already luxuryNavy, per lib/pdf/theme.ts) section title text, called
  // out specifically for these pages rather than added to the shared
  // `s.sectionTitle` every other page also uses.
  accentHeaderRow: { flexDirection: isRtl ? "row-reverse" : "row", alignItems: "center", gap: 10, marginBottom: 16 },
  accentBar: { width: 4, height: 20, backgroundColor: COLOR.luxuryGold, borderRadius: 2 },

  /* ── Treatment Details & Payment Policy page ──────────────────────────── */
  // Services list: a literal "•" bullet glyph (not a shape) followed by the
  // service name in luxuryGold, description below it in luxuryNavy —
  // `marginBottom: 12` between items per the reference brochure's spacing.
  detailBullet: { flexDirection: isRtl ? "row-reverse" : "row", gap: 8, marginBottom: 12 },
  detailBulletMark: { fontSize: 13, fontFamily: pdfFontFamily(locale, true), color: COLOR.luxuryGold, lineHeight: 1.2 },
  detailTitle: {
    fontSize: 11.5,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryGold,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 3,
    textAlign: isRtl ? "right" : "left",
  },
  detailBody: { fontSize: 10, color: COLOR.luxuryNavy, lineHeight: 1.5, textAlign: isRtl ? "right" : "left" },
  policyDivider: { height: 1, backgroundColor: COLOR.hairline, marginTop: 6, marginBottom: 24 },

  // Payment Policy sub-headers ("Payment Options"/"Payment Method") are
  // deliberately styled *more* prominently than a Services bullet — a wider
  // uppercase heading with its own gold underline accent — since these read
  // as their own mini-sections, not list items among many.
  policyItemBlock: { marginBottom: 18 },
  policyItemTitle: {
    fontSize: 11,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryNavy,
    textTransform: "uppercase",
    letterSpacing: 2,
    paddingBottom: 5,
    marginBottom: 6,
    borderBottomWidth: 1.5,
    borderBottomColor: COLOR.luxuryGold,
    textAlign: isRtl ? "right" : "left",
  },
  policyItemBody: { fontSize: 10, color: COLOR.slate, lineHeight: 1.5, textAlign: isRtl ? "right" : "left" },

  // Bank Transfer Details — a selected BankAccount definition's block,
  // styled as a light "card" (this page has no dark background to match
  // `aboutContactBlock`'s treatment against). `bankDetailKey`'s fixed width
  // keeps every label column aligned, same role as `aboutContactKey`'s.
  bankDetailsBlock: {
    marginTop: 4,
    backgroundColor: COLOR.enamel,
    borderRadius: 8,
    padding: 16,
  },
  bankDetailRow: { flexDirection: "row", gap: 6, marginBottom: 6 },
  bankDetailKey: {
    fontSize: 10,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.gold,
    textTransform: "uppercase",
    letterSpacing: 1,
    width: 90,
    textAlign: isRtl ? "right" : "left",
  },
  // Deliberately left aligned unconditionally, same reasoning as
  // `aboutContactValue` — bank names/IBAN/SWIFT are Latin/numeric data, not
  // reading content.
  bankDetailValue: { fontSize: 10.5, fontFamily: pdfFontFamily(locale, true), color: COLOR.luxuryNavy },

  /* ── Treatments Catalog page ───────────────────────────────────────────
   * A filled navy banner (not the thin `AccentSectionTitle` rule used
   * elsewhere) — the brief's "dark/navy header", styled to read as a
   * distinct closing statement rather than another mid-document section. */
  catalogBanner: {
    backgroundColor: COLOR.luxuryNavy,
    borderRadius: 6,
    paddingVertical: 18,
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  catalogBannerTitle: {
    fontSize: 20,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.white,
    textTransform: "uppercase",
    letterSpacing: 2.5,
    textAlign: isRtl ? "right" : "left",
  },
  catalogBannerRule: {
    width: 48,
    height: 2.5,
    backgroundColor: COLOR.luxuryGold,
    marginTop: 10,
    alignSelf: isRtl ? "flex-end" : "flex-start",
  },
  // Two-column flex grid — react-pdf has no CSS grid, so `flexWrap` on a
  // `flexDirection: "row"` container plus a fixed sub-100%-of-2 item width
  // (with a gap taken out of it) is what actually produces two columns.
  // Reversed for Arabic so the first catalog item reads top-right, not
  // top-left.
  catalogGrid: { flexDirection: isRtl ? "row-reverse" : "row", flexWrap: "wrap", gap: 16 },
  catalogItem: {
    width: "47%",
    borderWidth: 1,
    borderColor: COLOR.hairline,
    borderRadius: 8,
    padding: 16,
    backgroundColor: COLOR.enamel,
    marginBottom: 16,
  },
  catalogItemTitle: {
    fontSize: 12,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryGold,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 6,
    textAlign: isRtl ? "right" : "left",
  },
  catalogItemBody: { fontSize: 9.5, color: COLOR.muted, lineHeight: 1.5, textAlign: isRtl ? "right" : "left" },

  /* ── About Clinic page — the document's back cover, mirroring the
   * front cover's full-bleed `luxuryNavy` treatment (lib/pdf/theme.ts's
   * `s.coverPage`) rather than the white `contentPage` every other page
   * uses, so the brochure opens and closes on the same branded note. ── */
  aboutTitle: {
    fontSize: 26,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryGold,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    textAlign: isRtl ? "right" : "left",
  },
  aboutRule: {
    width: 88,
    height: 3,
    backgroundColor: COLOR.luxuryGold,
    marginTop: 20,
    marginBottom: 24,
    alignSelf: isRtl ? "flex-end" : "flex-start",
  },
  aboutMission: { fontSize: 13, color: "#C7D2DB", lineHeight: 1.7, textAlign: isRtl ? "right" : "left" },
  // Each of the two brand-copy sections ("Beyond a Clinic" / "Our Vision")
  // gets its own bottom margin here rather than relying on the last
  // element inside it — bullets and the footer tagline both need their
  // own spacing above without also having to carry the section gap.
  aboutSection: { marginBottom: 22 },
  aboutSectionHeading: {
    fontSize: 15,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryGold,
    textTransform: "uppercase",
    letterSpacing: 2,
    marginBottom: 10,
    textAlign: isRtl ? "right" : "left",
  },
  aboutBulletList: { marginTop: 14 },
  aboutBulletRow: { flexDirection: isRtl ? "row-reverse" : "row", gap: 8, marginBottom: 6 },
  aboutBulletMark: { fontSize: 12, fontFamily: pdfFontFamily(locale, true), color: COLOR.luxuryGold, lineHeight: 1.4 },
  aboutBulletText: { fontSize: 11.5, color: "#C7D2DB", lineHeight: 1.5, flex: 1, textAlign: isRtl ? "right" : "left" },
  aboutFooterLine: {
    fontSize: 11,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryGold,
    textTransform: "uppercase",
    letterSpacing: 2,
    marginTop: 14,
    textAlign: isRtl ? "right" : "left",
  },
  aboutContactBlock: {
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.18)",
    paddingTop: 22,
  },
  aboutContactLabel: {
    fontSize: 10,
    color: COLOR.muted,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginBottom: 10,
    textAlign: isRtl ? "right" : "left",
  },
  // Already flipped per-instance in JSX below (`locale === "ar" ? {
  // flexDirection: "row-reverse" } : undefined`) — left as plain "row" here
  // since that inline override takes precedence.
  aboutContactRow: { flexDirection: "row", gap: 6, marginBottom: 6 },
  aboutContactKey: {
    fontSize: 11,
    fontFamily: pdfFontFamily(locale, true),
    color: COLOR.luxuryGold,
    width: 60,
    textAlign: isRtl ? "right" : "left",
  },
  // Deliberately left aligned unconditionally — address/phone/email/handle
  // are Latin/numeric contact data, not reading content, regardless of
  // which language the surrounding document is in.
  aboutContactValue: { fontSize: 11, color: COLOR.white },
  });
}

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

/**
 * Cases flow naturally, 2-3 per page depending on how much room is left —
 * no forced `break` per case. Each case block is `wrap={false}` so an
 * individual before/after pair never splits mid-image across a page
 * boundary, but nothing forces a case onto a fresh page it doesn't need.
 */
export function BeforeAfterPage({
  clinicName,
  t,
  locale,
}: {
  clinicName: string;
  t: PdfTranslator;
  locale: PdfLocale;
}) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>{t("gallery.pageHeader")}</Text>
      </View>

      {BEFORE_AFTER_CASES.map((c) => (
        <View key={c.id} style={styles.caseBlock} wrap={false}>
          <Text style={styles.caseTitle}>{t(`gallery.cases.${c.id}.title`)}</Text>
          <Text style={styles.caseBody}>{t(`gallery.cases.${c.id}.body`)}</Text>
          <View style={styles.caseImages}>
            <View style={styles.caseImageCol}>
              <Text style={styles.caseImageLabelBefore}>{t("gallery.before")}</Text>
              <PdfImageSlot relPath={c.before} style={styles.caseImage} />
            </View>
            <View style={styles.caseImageCol}>
              <Text style={styles.caseImageLabelAfter}>{t("gallery.after")}</Text>
              <PdfImageSlot relPath={c.after} style={styles.caseImage} />
            </View>
          </View>
        </View>
      ))}

      <PageFooter clinicName={clinicName} page={t("gallery.footer")} t={t} locale={locale} />
    </Page>
  );
}

/** Shared "gold bar + navy heading" treatment for this page's two section
 * titles — see `styles.accentHeaderRow`/`accentBar` for why it's local to
 * this page rather than folded into the shared `s.sectionTitle`. */
function AccentSectionTitle({ children, locale }: { children: string; locale: PdfLocale }) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  return (
    <View style={styles.accentHeaderRow}>
      <View style={styles.accentBar} />
      <Text style={[s.sectionTitle, { marginBottom: 0 }]}>{children}</Text>
    </View>
  );
}

/**
 * The Accommodation section on its own page — no VIP Inclusions bullets
 * here (those duplicated `TreatmentPolicyPage`'s own Services list below,
 * which is the fuller version of the same six topics; keeping both was the
 * "multiple messy pages with duplicate content" problem). Large featured
 * hero photo, then the remaining 2 photos in a 2-column grid underneath —
 * same shape as the web builder's `AccommodationGallery`
 * (components/offer/MarketingBlocks.tsx) — and every one of `HOTEL_IMAGES`'s
 * 3 photos appears exactly once.
 */
export function AccommodationPage({
  clinicName,
  t,
  locale,
}: {
  clinicName: string;
  t: PdfTranslator;
  locale: PdfLocale;
}) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  const [hotelHero, ...hotelGridImages] = HOTEL_IMAGES;

  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>{t("accommodation.pageHeader")}</Text>
      </View>

      <AccentSectionTitle locale={locale}>{t("accommodation.sectionTitle")}</AccentSectionTitle>

      <PdfImageSlot relPath={hotelHero} style={styles.accommodationHero} />
      <View style={styles.accommodationGrid}>
        {hotelGridImages.map((relPath) => (
          <PdfImageSlot key={relPath} relPath={relPath} style={styles.accommodationGridImage} />
        ))}
      </View>

      <PageFooter clinicName={clinicName} page={t("accommodation.footer")} t={t} locale={locale} />
    </Page>
  );
}

/**
 * The single, unified page for every practical/non-marketing term a patient
 * needs before committing — what's included in the arranged travel/care
 * package (spelled out in full, replacing the shorter, now-deleted VIP
 * Inclusions bullets) and how payment actually works. Previously two
 * separate pages (`TreatmentDetailsPage` + a distinct payment section);
 * merged into one since the split read as duplicate/fragmented content
 * rather than two genuinely different topics. `SERVICE_DETAILS_IDS`/
 * `PAYMENT_POLICY_IDS` (lib/marketing-content.ts) hold the display order;
 * the actual title/body text lives in messages/{en,tr}.json under
 * `Pdf.policy.services.<id>`/`Pdf.policy.payment.<id>` — this component is
 * purely layout.
 */
export function TreatmentPolicyPage({
  clinicName,
  bankAccount,
  t,
  locale,
}: {
  clinicName: string;
  /** A selected Bank Account definition (Phase 1 CRM) — renders a new
   * "Bank Transfer Details" block below the payment policy text when
   * present; omitted entirely otherwise, since there's no prior hardcoded
   * bank data on this page to fall back to. */
  bankAccount?: { bankName: string; accountHolder: string; iban: string; swift: string | null; currency: string } | null;
  t: PdfTranslator;
  locale: PdfLocale;
}) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>{t("policy.pageHeader")}</Text>
      </View>

      <AccentSectionTitle locale={locale}>{t("policy.sectionTitle")}</AccentSectionTitle>

      {SERVICE_DETAILS_IDS.map((id) => (
        <View key={id} style={styles.detailBullet} wrap={false}>
          <Text style={styles.detailBulletMark}>•</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.detailTitle}>{t(`policy.services.${id}.title`)}</Text>
            <Text style={styles.detailBody}>{t(`policy.services.${id}.body`)}</Text>
          </View>
        </View>
      ))}

      <View style={styles.policyDivider} />

      <AccentSectionTitle locale={locale}>{t("policy.paymentSectionTitle")}</AccentSectionTitle>

      {PAYMENT_POLICY_IDS.map((id) => (
        <View key={id} style={styles.policyItemBlock} wrap={false}>
          <Text style={styles.policyItemTitle}>{t(`policy.payment.${id}.title`)}</Text>
          <Text style={styles.policyItemBody}>{t(`policy.payment.${id}.body`)}</Text>
        </View>
      ))}

      {bankAccount ? (
        <View style={styles.policyItemBlock} wrap={false}>
          <Text style={styles.policyItemTitle}>{t("policy.bankTransfer.title")}</Text>
          <View style={styles.bankDetailsBlock}>
            <View style={[styles.bankDetailRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.bankDetailKey}>{t("policy.bankTransfer.bankName")}</Text>
              <Text style={styles.bankDetailValue}>{bankAccount.bankName}</Text>
            </View>
            <View style={[styles.bankDetailRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.bankDetailKey}>{t("policy.bankTransfer.accountHolder")}</Text>
              <Text style={styles.bankDetailValue}>{bankAccount.accountHolder}</Text>
            </View>
            <View style={[styles.bankDetailRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.bankDetailKey}>{t("policy.bankTransfer.iban")}</Text>
              <Text style={styles.bankDetailValue}>{bankAccount.iban}</Text>
            </View>
            {bankAccount.swift ? (
              <View style={[styles.bankDetailRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
                <Text style={styles.bankDetailKey}>{t("policy.bankTransfer.swift")}</Text>
                <Text style={styles.bankDetailValue}>{bankAccount.swift}</Text>
              </View>
            ) : null}
            <View style={[styles.bankDetailRow, { marginBottom: 0 }, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.bankDetailKey}>{t("policy.bankTransfer.currency")}</Text>
              <Text style={styles.bankDetailValue}>{bankAccount.currency}</Text>
            </View>
          </View>
        </View>
      ) : null}

      <PageFooter clinicName={clinicName} page={t("policy.footer")} t={t} locale={locale} />
    </Page>
  );
}

/**
 * Closing catalog page — a broad menu of services offered (as opposed to
 * `TreatmentPolicyPage` above, which covers the travel/care *package* and
 * payment terms). `TREATMENT_CATALOG_IDS` (lib/marketing-content.ts) holds
 * the display order; text lives in messages/{en,tr}.json under
 * `Pdf.catalog.items.<id>` — this component is purely layout.
 */
export function TreatmentsCatalogPage({
  clinicName,
  t,
  locale,
}: {
  clinicName: string;
  t: PdfTranslator;
  locale: PdfLocale;
}) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  return (
    <Page size="A4" style={s.contentPage}>
      <View style={s.pageHeader} fixed>
        <Text style={s.pageHeaderClinic}>{clinicName}</Text>
        <Text style={s.pageHeaderLabel}>{t("catalog.pageHeader")}</Text>
      </View>

      <View style={styles.catalogBanner}>
        <Text style={styles.catalogBannerTitle}>{t("catalog.bannerTitle")}</Text>
        <View style={styles.catalogBannerRule} />
      </View>

      <View style={styles.catalogGrid}>
        {TREATMENT_CATALOG_IDS.map((id) => (
          <View key={id} style={styles.catalogItem} wrap={false}>
            <Text style={styles.catalogItemTitle}>{t(`catalog.items.${id}.title`)}</Text>
            <Text style={styles.catalogItemBody}>{t(`catalog.items.${id}.body`)}</Text>
          </View>
        ))}
      </View>

      <PageFooter clinicName={clinicName} page={t("catalog.footer")} t={t} locale={locale} />
    </Page>
  );
}

/**
 * The document's back cover — full-bleed `luxuryNavy`, mirroring the front
 * cover (`s.coverPage`) rather than the white `contentPage` every other
 * page uses, so the brochure opens and closes on the same branded note.
 * Contact details are optional props: a clinic with none set yet still
 * renders a clean page, just without the contact block at the bottom.
 * `address` — a real street address, like `phone`/`email` — is never
 * translated (rule: contact data stays as entered); the three network-scale
 * "Beyond a Clinic" bullets are fixed brand copy (not data), so they do
 * translate, via `t("about.highlight1"/"2"/"3")` below.
 */
export function AboutClinicPage({
  clinicName,
  address,
  phone,
  email,
  t,
  locale,
}: {
  clinicName: string;
  address?: string;
  phone?: string;
  email?: string;
  t: PdfTranslator;
  locale: PdfLocale;
}) {
  const s = getSharedStyles(locale);
  const styles = getStyles(locale);
  const hasContactDetails = Boolean(address || phone || email);
  const highlights = [t("about.highlight1"), t("about.highlight2"), t("about.highlight3")];

  return (
    <Page size="A4" style={s.coverPage}>
      <View>
        {/* "ar.json"'s `about.title` is deliberately just the Arabic word
            for "About" — no `{clinicName}` token — so the Latin clinic name
            can render as its own sibling instead of being interpolated into
            the Arabic string (same reasoning as lib/pdf/bidi.tsx). */}
        {locale === "ar" ? (
          <View style={{ flexDirection: "row-reverse", flexWrap: "wrap" }}>
            <Text style={styles.aboutTitle}>{clinicName} </Text>
            <Text style={styles.aboutTitle}>{t("about.title")}</Text>
          </View>
        ) : (
          <Text style={styles.aboutTitle}>{t("about.title", { clinicName })}</Text>
        )}
        <View style={styles.aboutRule} />

        <View style={styles.aboutSection}>
          <Text style={styles.aboutSectionHeading}>{t("about.beyondClinicHeading")}</Text>
          <Text style={styles.aboutMission}>{t("about.beyondClinicBody")}</Text>
          <View style={styles.aboutBulletList}>
            {highlights.map((highlight) => (
              <View key={highlight} style={styles.aboutBulletRow}>
                <Text style={styles.aboutBulletMark}>•</Text>
                <Text style={styles.aboutBulletText}>{highlight}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.aboutSection}>
          <Text style={styles.aboutSectionHeading}>{t("about.visionHeading")}</Text>
          <Text style={styles.aboutMission}>{t("about.visionBody")}</Text>
          <Text style={styles.aboutFooterLine}>{t("about.footerLine")}</Text>
        </View>
      </View>

      {hasContactDetails ? (
        <View style={styles.aboutContactBlock}>
          <Text style={styles.aboutContactLabel}>{t("about.contactLabel")}</Text>
          {address ? (
            <View style={[styles.aboutContactRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.aboutContactKey}>{t("about.address")}</Text>
              <Text style={styles.aboutContactValue}>{address}</Text>
            </View>
          ) : null}
          {phone ? (
            <View style={[styles.aboutContactRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.aboutContactKey}>{t("about.phone")}</Text>
              <Text style={styles.aboutContactValue}>{phone}</Text>
            </View>
          ) : null}
          {email ? (
            <View style={[styles.aboutContactRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
              <Text style={styles.aboutContactKey}>{t("about.email")}</Text>
              <Text style={styles.aboutContactValue}>{email}</Text>
            </View>
          ) : null}
          {/* Static brand handle, unlike address/phone/email above — not
              yet a per-clinic DB field, so there's nothing to make this
              conditional on. */}
          <View style={[styles.aboutContactRow, locale === "ar" ? { flexDirection: "row-reverse" } : undefined]}>
            <Text style={styles.aboutContactKey}>{t("about.instagram")}</Text>
            <Text style={styles.aboutContactValue}>{CLINIC_CONTACT.instagram}</Text>
          </View>
        </View>
      ) : null}
    </Page>
  );
}
