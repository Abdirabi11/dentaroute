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
export const BEFORE_AFTER_CASES = [
  {
    title: "Implants Smile",
    body: "Full-arch rehabilitation with screwed zirconia.",
    before: "images/marketing/before-1.jpg",
    after: "images/marketing/after-1.jpg",
  },
  {
    title: "Veneers Smile",
    body: "Twenty laminate veneers, digitally designed.",
    before: "images/marketing/before-2.jpg",
    after: "images/marketing/after-2.jpg",
  },
  {
    title: "Crowns Smile",
    body: "Twenty-three zirconium crowns on prepared teeth.",
    before: "images/marketing/before-3.jpg",
    after: "images/marketing/after-3.jpg",
  },
];

export const HOTEL_IMAGES = [
  "images/marketing/hotel-1.jpg",
  "images/marketing/hotel-2.jpg",
  "images/marketing/hotel-3.jpg",
];
