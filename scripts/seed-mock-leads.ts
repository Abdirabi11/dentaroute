import "dotenv/config";
import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";
import { processHydratedLead } from "@/lib/ingestion/processor";
import type { NormalizedLead } from "@/lib/ingestion/types";

/* -------------------------------------------------------------------------
 * Demo data: 20 ad leads (10 Meta, 10 TikTok) pushed through the real
 * ingestion pipeline — the same `IngestedLead` → `processHydratedLead` path
 * a webhook takes after hydration — so routing, phone dedup, qualifying-
 * answer promotion and attribution (incl. click ids and campaign taxonomy)
 * all run for real.
 *
 *   npx tsx scripts/seed-mock-leads.ts            seed (safe to re-run)
 *   npx tsx scripts/seed-mock-leads.ts --remove   delete the mock leads again
 *
 * Safe to re-run: leads already ingested (same channel + external id) are
 * skipped; the ad accounts, TikTok source and tag are upserted. Each lead
 * is attributed to the campaign for its own market (a Belgian lead comes
 * from the Benelux campaign, not the UK one), so the attribution report
 * reads the way a real account would.
 *
 * Everything is identifiable as fake: every lead gets the "Mock data" tag,
 * every email is on the reserved example.com domain, every external id and
 * ad account starts with "mock_". The phone numbers are valid-format (the
 * pipeline rejects invalid ones) but made up — don't message these leads.
 * ---------------------------------------------------------------------- */

const MOCK_TAG = { label: "Mock data", color: "#94A3B8" };
const DAY_MS = 24 * 60 * 60 * 1000;

interface Campaign {
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  ads: { adId: string; adName: string }[];
  formId: string;
  formName: string;
}

const META_CAMPAIGNS: Campaign[] = [
  {
    campaignId: "120210000000000101",
    campaignName: "PM | DEMOCLINIC | LF | EN-UK | ABDI | ABO | V1",
    adsetId: "120210000000001101",
    adsetName: "UK | 35-65 | Implants",
    ads: [
      { adId: "120210000000011101", adName: "UK Implants | Video | Patient story" },
      { adId: "120210000000011102", adName: "UK Implants | Carousel | Before-after" },
    ],
    formId: "905000000000101",
    formName: "UK Free Consultation Form",
  },
  {
    campaignId: "120210000000000102",
    campaignName: "PM | DEMOCLINIC | LF | DE-DACH | ABDI | CBO | V2",
    adsetId: "120210000000001102",
    adsetName: "DACH | 30-60 | Veneers & Crowns",
    ads: [{ adId: "120210000000011201", adName: "DE Hollywood Smile | Reel" }],
    formId: "905000000000102",
    formName: "DE Kostenlose Beratung",
  },
  {
    campaignId: "120210000000000103",
    campaignName: "PM | DEMOCLINIC | LF | NL-BENELUX | ABDI | ABO | V1",
    adsetId: "120210000000001103",
    adsetName: "Benelux | 35-65 | All-on-4",
    ads: [{ adId: "120210000000011301", adName: "NL All-on-4 | Static | Price anchor" }],
    formId: "905000000000103",
    formName: "NL Gratis Consult",
  },
];

const TIKTOK_CAMPAIGNS: Campaign[] = [
  {
    campaignId: "1802000000000201",
    campaignName: "TT | DEMOCLINIC | LF | EN-UK | ABDI | SMART | V1",
    adsetId: "1802000000002201",
    adsetName: "UK | Smile makeover | 25-54",
    ads: [
      { adId: "1802000000022101", adName: "UK Smile Transformation | UGC 1" },
      { adId: "1802000000022102", adName: "UK Smile Transformation | UGC 2" },
    ],
    formId: "7402000000000201",
    formName: "TikTok Instant Form UK",
  },
  {
    campaignId: "1802000000000202",
    campaignName: "TT | DEMOCLINIC | LF | DE-DACH | ABDI | SMART | V1",
    adsetId: "1802000000002202",
    adsetName: "DACH | Implants | 30-60",
    ads: [{ adId: "1802000000022201", adName: "DE Implantate | Clinic tour" }],
    formId: "7402000000000202",
    formName: "TikTok Sofortformular DE",
  },
];

interface Person {
  name: string;
  phone: string;
  country: string;
  treatment: string;
  timing: string;
  xray: string;
}

const META_PEOPLE: Person[] = [
  { name: "Oliver Bennett", phone: "+44 7912 482301", country: "GB", treatment: "Full mouth dental implants", timing: "Within 1 month", xray: "Yes, I have a panoramic X-ray" },
  { name: "Elif Kaya", phone: "+44 7824 159603", country: "GB", treatment: "Zirconia crowns", timing: "1-3 months", xray: "No" },
  { name: "James O'Connor", phone: "+353 85 214 7736", country: "IE", treatment: "Single implant", timing: "Just researching", xray: "No" },
  { name: "Lukas Schneider", phone: "+49 1512 3487690", country: "DE", treatment: "Hollywood smile (veneers)", timing: "1-3 months", xray: "No" },
  { name: "Ayşe Yılmaz", phone: "+49 1573 2219845", country: "DE", treatment: "Zirconia crowns", timing: "Within 1 month", xray: "Yes, I have a panoramic X-ray" },
  { name: "Jonas Becker", phone: "+49 1523 8841207", country: "DE", treatment: "All-on-4 implants", timing: "3-6 months", xray: "No" },
  { name: "Sophie van Dijk", phone: "+31 6 41278853", country: "NL", treatment: "All-on-4 implants", timing: "1-3 months", xray: "Yes, I have a panoramic X-ray" },
  { name: "Mehmet Demir", phone: "+31 6 28391174", country: "NL", treatment: "Full mouth dental implants", timing: "Within 1 month", xray: "Yes, I have a panoramic X-ray" },
  { name: "Charlotte Dubois", phone: "+32 470 18 36 52", country: "BE", treatment: "Hollywood smile (veneers)", timing: "3-6 months", xray: "No" },
  { name: "Laura Janssens", phone: "+32 486 52 91 04", country: "BE", treatment: "Teeth whitening + veneers", timing: "Just researching", xray: "No" },
];

const TIKTOK_PEOPLE: Person[] = [
  { name: "Noah Williams", phone: "+44 7488 306915", country: "GB", treatment: "Hollywood smile (veneers)", timing: "Within 1 month", xray: "No" },
  { name: "Hannah Clarke", phone: "+44 7563 914228", country: "GB", treatment: "Teeth whitening + veneers", timing: "1-3 months", xray: "No" },
  { name: "Zeynep Arslan", phone: "+31 6 53902261", country: "NL", treatment: "Zirconia crowns", timing: "1-3 months", xray: "No" },
  { name: "Lotte de Vries", phone: "+31 6 71483306", country: "NL", treatment: "Hollywood smile (veneers)", timing: "Just researching", xray: "No" },
  { name: "Emre Çelik", phone: "+32 493 67 20 85", country: "BE", treatment: "Single implant", timing: "Within 1 month", xray: "Yes, I have a panoramic X-ray" },
  { name: "Mia Hoffmann", phone: "+49 1606 3321478", country: "DE", treatment: "Full mouth dental implants", timing: "3-6 months", xray: "Yes, I have a panoramic X-ray" },
  { name: "Burak Şahin", phone: "+49 1705 6628143", country: "DE", treatment: "All-on-4 implants", timing: "Within 1 month", xray: "No" },
  { name: "Daniel Fischer", phone: "+43 664 3827519", country: "AT", treatment: "Single implant", timing: "1-3 months", xray: "No" },
  { name: "Chloé Martin", phone: "+33 6 12 48 93 57", country: "FR", treatment: "Hollywood smile (veneers)", timing: "3-6 months", xray: "No" },
  { name: "Isabella Rossi", phone: "+39 347 218 6634", country: "IT", treatment: "Zirconia crowns", timing: "Just researching", xray: "No" },
];

/** Qualifying-question keys as a clinic's form would produce them — each
 * matches exactly one of the processor's treatment/urgency/x-ray hints. */
function formAnswers(person: Person, nameKey: string, email: string) {
  return [
    { key: nameKey, value: person.name },
    { key: "phone_number", value: person.phone },
    { key: "email", value: email },
    { key: "which_treatment_are_you_interested_in", value: person.treatment },
    { key: "when_would_you_like_to_travel", value: person.timing },
    { key: "do_you_have_a_panoramic_x_ray", value: person.xray },
  ];
}

function emailFor(person: Person): string {
  const local = person.name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .toLowerCase()
    .replace(/[^a-z]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return `${local}@example.com`;
}

function randomToken(bytes: number): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

/** Campaign for the lead's market, by the "LANG-MARKET" taxonomy segment;
 * markets a platform has no campaign for fall back to the English one. */
const MARKET_BY_COUNTRY: Record<string, string> = { GB: "EN-UK", IE: "EN-UK", DE: "DE-DACH", AT: "DE-DACH", NL: "NL-BENELUX", BE: "NL-BENELUX" };

function campaignFor(person: Person, campaigns: Campaign[]): Campaign {
  const market = MARKET_BY_COUNTRY[person.country] ?? "EN-UK";
  return campaigns.find((c) => c.campaignName.includes(`| ${market} |`)) ?? campaigns.find((c) => c.campaignName.includes("| EN-UK |")) ?? campaigns[0];
}

function buildLead(channel: "meta" | "tiktok", person: Person, index: number, campaigns: Campaign[], now: Date): NormalizedLead {
  const campaign = campaignFor(person, campaigns);
  const ad = campaign.ads[index % campaign.ads.length];
  const email = emailFor(person);
  const submittedAt = new Date(now.getTime() - ((index * 29) % 14) * DAY_MS - index * 37 * 60 * 1000);
  const externalId = `mock_${channel}_lead_${String(index + 1).padStart(3, "0")}`;
  const answers = formAnswers(person, channel === "meta" ? "full_name" : "name", email);

  const clickId = channel === "meta" ? `ARA${randomToken(24)}` : `E.C.P.${randomToken(30)}`;
  return {
    externalId,
    fullName: person.name,
    phoneRaw: person.phone,
    email,
    countryCode: person.country,
    attribution: {
      channel,
      platform: channel === "meta" ? (index % 3 === 0 ? "ig" : "fb") : undefined,
      campaignId: campaign.campaignId,
      campaignName: campaign.campaignName,
      adsetId: campaign.adsetId,
      adsetName: campaign.adsetName,
      adId: ad.adId,
      adName: ad.adName,
      formId: campaign.formId,
      formName: campaign.formName,
      isOrganic: false,
      clickId,
      clickIdKind: channel === "meta" ? "ctwa_clid" : "ttclid",
    },
    answers,
    submittedAt,
    // Shaped like each platform's own payload (Graph API lead / TikTok
    // webhook entry), for the IngestedLead.raw audit copy.
    raw:
      channel === "meta"
        ? {
            id: externalId,
            created_time: submittedAt.toISOString(),
            ad_id: ad.adId,
            form_id: campaign.formId,
            is_organic: false,
            field_data: answers.map((a) => ({ name: a.key, values: [a.value] })),
            mock: true,
          }
        : {
            object: 1,
            entry: [
              {
                id: externalId,
                lead_source: "INSTANT_FORM",
                page_id: campaign.formId,
                page_name: campaign.formName,
                advertiser_id: "mock_tiktok_adv_123",
                campaign_id: campaign.campaignId,
                campaign_name: campaign.campaignName,
                adgroup_id: campaign.adsetId,
                adgroup_name: campaign.adsetName,
                ad_id: ad.adId,
                ad_name: ad.adName,
                create_time: Math.floor(submittedAt.getTime() / 1000),
                changes: answers.map((a) => ({ field: a.key, value: a.value })).concat([{ field: "ttclid", value: clickId }]),
              },
            ],
            mock: true,
          },
  };
}

/** Deletes every mock-tagged lead (attribution, tags, activities and tasks
 * cascade with it) and the mock `IngestedLead` rows. Conversations keep
 * their history but are unlinked first — that relation doesn't cascade. The
 * mock ad accounts, "TikTok Ads" source and tag are left in place. */
async function removeMockLeads(clinicId: string): Promise<void> {
  const tag = await prisma.tag.findUnique({ where: { clinicId_label: { clinicId, label: MOCK_TAG.label } } });
  const leadIds = tag ? (await prisma.leadTag.findMany({ where: { tagId: tag.id }, select: { leadId: true } })).map((t) => t.leadId) : [];
  const [, leads, ingested] = await prisma.$transaction([
    prisma.conversation.updateMany({ where: { leadId: { in: leadIds } }, data: { leadId: null } }),
    prisma.lead.deleteMany({ where: { id: { in: leadIds }, clinicId } }),
    prisma.ingestedLead.deleteMany({ where: { clinicId, channel: { in: ["meta", "tiktok"] }, externalId: { startsWith: "mock_" } } }),
  ]);
  console.log(`Removed ${leads.count} mock leads and ${ingested.count} mock ingestion records.`);
}

async function main(): Promise<void> {
  const clinic = await prisma.clinic.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
  if (!clinic) throw new Error("No clinic found — seed the database first (npm run db:seed).");
  console.log(`Clinic: ${clinic.name} (${clinic.id})\n`);

  if (process.argv.includes("--remove")) {
    await removeMockLeads(clinic.id);
    return;
  }

  // Preflight: every phone must pass the pipeline's own validation, or the
  // lead would land with phoneInvalid and no dedup — fail before writing.
  const invalid = [...META_PEOPLE, ...TIKTOK_PEOPLE].filter((p) => !parsePhone(p.phone)?.valid);
  if (invalid.length > 0) throw new Error(`Invalid mock phone numbers: ${invalid.map((p) => `${p.name} ${p.phone}`).join(", ")}`);

  const metaSource = await prisma.source.findFirst({ where: { clinicId: clinic.id, name: "Meta Lead", isActive: true } });
  const tiktokSource = await prisma.source.upsert({
    where: { clinicId_name: { clinicId: clinic.id, name: "TikTok Ads" } },
    update: {},
    create: { clinicId: clinic.id, name: "TikTok Ads", kind: "CAMPAIGN", sortOrder: 3 },
  });

  const accountDefaults = { accessToken: "mock-token-not-real", isActive: true };
  const metaAccount = await prisma.adAccount.upsert({
    where: { clinicId_channel_externalId: { clinicId: clinic.id, channel: "meta", externalId: "mock_meta_page_123" } },
    update: { defaultSourceId: metaSource?.id ?? null },
    create: { clinicId: clinic.id, channel: "meta", externalId: "mock_meta_page_123", name: "Mock Meta Page (demo)", defaultSourceId: metaSource?.id, ...accountDefaults },
  });
  const tiktokAccount = await prisma.adAccount.upsert({
    where: { clinicId_channel_externalId: { clinicId: clinic.id, channel: "tiktok", externalId: "mock_tiktok_adv_123" } },
    update: { defaultSourceId: tiktokSource.id },
    create: { clinicId: clinic.id, channel: "tiktok", externalId: "mock_tiktok_adv_123", name: "Mock TikTok Advertiser (demo)", defaultSourceId: tiktokSource.id, ...accountDefaults },
  });

  const tag = await prisma.tag.upsert({
    where: { clinicId_label: { clinicId: clinic.id, label: MOCK_TAG.label } },
    update: {},
    create: { clinicId: clinic.id, ...MOCK_TAG },
  });

  const now = new Date();
  const batches = [
    { account: metaAccount, leads: META_PEOPLE.map((p, i) => buildLead("meta", p, i, META_CAMPAIGNS, now)) },
    { account: tiktokAccount, leads: TIKTOK_PEOPLE.map((p, i) => buildLead("tiktok", p, i, TIKTOK_CAMPAIGNS, now)) },
  ];

  let created = 0;
  let reused = 0;
  let skipped = 0;
  for (const { account, leads } of batches) {
    for (const lead of leads) {
      const existing = await prisma.ingestedLead.findUnique({ where: { channel_externalId: { channel: account.channel, externalId: lead.externalId } } });
      if (existing) {
        skipped++;
        continue;
      }
      // Same first step as the webhook route: persist the raw payload.
      const ingested = await prisma.ingestedLead.create({
        data: { clinicId: clinic.id, channel: account.channel, externalId: lead.externalId, raw: lead.raw as object, status: "RECEIVED" },
      });
      const result = await processHydratedLead(clinic.id, account.id, ingested.id, lead);
      await prisma.leadTag.upsert({
        where: { leadId_tagId: { leadId: result.leadId, tagId: tag.id } },
        update: {},
        create: { leadId: result.leadId, tagId: tag.id },
      });
      if (result.reusedExistingLead) reused++;
      else created++;
    }
  }
  console.log(`Ingested: ${created} new leads, ${reused} attached to existing leads, ${skipped} already ingested (skipped).\n`);

  // Verification — read back what the pipeline actually wrote.
  const rows = await prisma.lead.findMany({
    where: { clinicId: clinic.id, tags: { some: { tagId: tag.id } } },
    select: {
      fullName: true,
      phoneE164: true,
      country: true,
      treatmentInterest: true,
      urgency: true,
      hasXray: true,
      source: { select: { name: true } },
      stage: { select: { name: true } },
      attribution: { select: { channel: true, platform: true, campaignName: true, adName: true, clickIdKind: true, clickId: true, parsed: true } },
    },
    orderBy: [{ attribution: { channel: "asc" } }, { fullName: "asc" }],
  });
  console.table(
    rows.map((r) => ({
      name: r.fullName,
      phone: r.phoneE164,
      country: r.country,
      channel: `${r.attribution?.channel}${r.attribution?.platform ? `/${r.attribution.platform}` : ""}`,
      source: r.source.name,
      stage: r.stage.name,
      treatment: r.treatmentInterest,
      when: r.urgency,
      xray: r.hasXray,
      campaign: r.attribution?.campaignName?.split("|")[3]?.trim(),
      click: r.attribution?.clickIdKind ? `${r.attribution.clickIdKind}:${r.attribution.clickId?.slice(0, 10)}…` : null,
    })),
  );

  const ingestedByStatus = await prisma.ingestedLead.groupBy({
    by: ["channel", "status"],
    where: { clinicId: clinic.id, externalId: { startsWith: "mock_" } },
    _count: { _all: true },
  });
  console.log("IngestedLead rows:", ingestedByStatus.map((g) => `${g.channel} ${g.status}: ${g._count._all}`).join(", "));
  console.log(`Mock-tagged leads: ${rows.length}; with attribution: ${rows.filter((r) => r.attribution).length}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
