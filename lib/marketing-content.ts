/** Web-only now — `components/offer/MarketingBlocks.tsx`'s `VipInclusions`
 * is the only remaining consumer. The PDF used to render this same list a
 * second time as its own "VIP Package Inclusions" section (`VipPackagePage`
 * in lib/pdf/MarketingSections.tsx), duplicating `SERVICE_DETAILS` below —
 * that page was deleted in favor of `SERVICE_DETAILS`'s fuller copy alone. */
export const inclusions = [
  { title: "Luxury Hotel Stay", body: "Five-star accommodation with daily breakfast; a companion is welcome on request." },
  { title: "VIP Transportation", body: "Airport reception and farewell, plus every transfer between hotel and clinic." },
  { title: "Comprehensive Medical Care", body: "Medications, treatments and full pre- and post-treatment evaluation included." },
  { title: "Professional Interpreter", body: "A dedicated interpreter accompanies you throughout the treatment." },
  { title: "Free X-Ray & 3D CBCT Scan", body: "Advanced imaging for accurate diagnosis and personalised planning." },
  { title: "Lifetime Material Guarantee", body: "A lifetime guarantee on all materials used in your restoration." },
];

/**
 * Marketing image paths, relative to `public/`. Single source of truth for
 * both the web gallery (`components/offer/MarketingBlocks.tsx`, prefixed
 * with `/`) and the PDF (`lib/pdf/MarketingSections.tsx`, resolved from
 * disk) — so the two can never reference different filenames.
 */
// `id` is a stable, language-independent lookup key for the PDF (see
// lib/pdf/MarketingSections.tsx's `BeforeAfterPage`, which reads its title/
// body from messages/{en,tr}.json's `Pdf.gallery.cases.<id>` instead of the
// `title`/`body` fields below) — the web gallery
// (components/offer/MarketingBlocks.tsx) still reads `title`/`body` directly
// and stays English-only/unchanged, so both fields stay here rather than
// moving wholesale into messages json.
export const BEFORE_AFTER_CASES = [
  {
    id: "implants",
    title: "Implants Smile",
    body: "Full-arch rehabilitation with screwed zirconia.",
    before: "images/marketing/before-1.jpg",
    after: "images/marketing/after-1.jpg",
  },
  {
    id: "veneers",
    title: "Veneers Smile",
    body: "Twenty laminate veneers, digitally designed.",
    before: "images/marketing/before-2.jpg",
    after: "images/marketing/after-2.jpg",
  },
  {
    id: "crowns",
    title: "Crowns Smile",
    body: "Twenty-three zirconium crowns on prepared teeth.",
    before: "images/marketing/before-3.jpg",
    after: "images/marketing/after-3.jpg",
  },
] as const;

export const HOTEL_IMAGES = [
  "images/marketing/hotel-1.jpg",
  "images/marketing/hotel-2.jpg",
  "images/marketing/hotel-3.jpg",
];

/**
 * Longer-form copy for the PDF's unified "Treatment Details and Payment
 * Policy" page (lib/pdf/MarketingSections.tsx's `TreatmentPolicyPage`) — the
 * fuller version of the same six topics `inclusions` above covers more
 * briefly for the web-only VIP Inclusions list.
 *
 * PDF-only (no web consumer, unlike `BEFORE_AFTER_CASES`/`HOTEL_IMAGES`
 * above), so the actual title/body text lives in messages/{en,tr}.json
 * under `Pdf.policy.services.<id>` — these are just the stable ids and
 * their display order.
 */
export const SERVICE_DETAILS_IDS = ["hotel", "transport", "medicalCare", "interpreter", "imaging", "guarantee"] as const;

export const PAYMENT_POLICY_IDS = ["terms"] as const;

/**
 * Copy for the closing "Our Dental Treatments" catalog page
 * (lib/pdf/MarketingSections.tsx's `TreatmentsCatalogPage`) — a broad menu
 * of services offered, distinct from `SERVICE_DETAILS_IDS` above (which
 * covers the travel/care *package*, not the dental procedures themselves).
 * PDF-only, same reasoning as above — text lives in messages json under
 * `Pdf.catalog.items.<id>`.
 */
export const TREATMENT_CATALOG_IDS = [
  "implants",
  "hollywoodSmile",
  "crowns",
  "veneers",
  "whitening",
  "smileDesign",
  "gingivalEsthetics",
  "orthodontics",
] as const;
