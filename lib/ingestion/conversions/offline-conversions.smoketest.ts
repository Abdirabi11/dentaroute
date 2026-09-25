import "dotenv/config";
import { buildCapiPayload } from "../meta-capi";
import { buildGoogleOfflineConversion } from "./google";
import { buildTikTokConversionEvent } from "./tiktok";
import { sha256Hex } from "./identifiers";

/* -------------------------------------------------------------------------
 * plan-phase4.md §4.5 acceptance criterion: "Offline conversion payloads
 * for all three platforms contain no key outside the allowlist (unit test
 * per builder)." Run with:
 *   npx tsx lib/ingestion/conversions/offline-conversions.smoketest.ts
 *
 * Each builder gets a lead object carrying every kind of clinical and
 * commercial field that must never leak. The test then checks:
 *   1. every key path in the payload — nested objects and arrays included —
 *      is in that builder's exact allowlist;
 *   2. no forbidden term appears anywhere in the serialized payload;
 *   3. identifiers are hashed (no raw email/phone), and field values are right.
 * ---------------------------------------------------------------------- */

let failures = 0;
function assertTrue(condition: boolean, message: string): void {
  if (condition) console.log(`  ok — ${message}`);
  else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

/** Every key path in `value`, arrays flattened to `[]`: `data[].user.email`. */
function keyPaths(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => keyPaths(item, `${prefix}[]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return [path, ...keyPaths(child, path)];
    });
  }
  return [];
}

const FORBIDDEN = ["treatment", "plan", "service", "urgency", "xray", "x-ray", "diagnosis", "procedure", "implant", "crown", "veneer", "jane", "doe"];

const RAW_EMAIL = "  Patient@Example.COM  ";
const RAW_PHONE = "+44 7700 900123";
const leadWithHealthData = {
  id: "lead_abc123",
  phoneE164: RAW_PHONE,
  phoneRaw: RAW_PHONE,
  email: RAW_EMAIL,
  fullName: "Jane Doe",
  treatmentInterest: "full_mouth_implants",
  urgency: "as_soon_as_possible",
  hasXray: true,
  plan: { id: "plan_1", title: "Full Mouth Reconstruction — 8 zirconia crowns", totalMinor: 850000 },
  services: [{ id: "svc_1", name: "Implant Placement" }, { id: "svc_2", name: "Sinus Lift" }],
};

function checkPayload(name: string, payload: unknown, allowedPaths: string[]): void {
  console.log(`\n${name}`);
  const paths = [...new Set(keyPaths(payload))];
  const extra = paths.filter((path) => !allowedPaths.includes(path));
  assertTrue(extra.length === 0, `no key outside the allowlist${extra.length ? ` (found: ${extra.join(", ")})` : ""}`);
  const serialized = JSON.stringify(payload).toLowerCase();
  const leaked = FORBIDDEN.filter((term) => serialized.includes(term));
  assertTrue(leaked.length === 0, `no forbidden term in the payload${leaked.length ? ` (found: ${leaked.join(", ")})` : ""}`);
  assertTrue(!serialized.includes("patient@example.com") && !serialized.includes("7700"), "no raw email or phone");
}

const convertedAt = new Date("2026-09-20T10:15:30Z");
const expectedEmailHash = sha256Hex("patient@example.com");
const expectedPhoneHash = sha256Hex("+447700900123");

// ---- Meta (Conversions API) — builder from Phase 3
const meta = buildCapiPayload(leadWithHealthData, 850000, "GBP", "ctwa.test.clid");
checkPayload("Meta CAPI (buildCapiPayload)", meta, [
  "event_name",
  "event_time",
  "action_source",
  "event_id",
  "user_data",
  "user_data.ph",
  "user_data.em",
  "user_data.ctwa_clid",
  "custom_data",
  "custom_data.value",
  "custom_data.currency",
]);

// ---- Google (Offline Conversion Import)
const google = buildGoogleOfflineConversion(leadWithHealthData, {
  gclid: "Cj0KCQtest-gclid",
  conversionAction: "customers/1234567890/conversionActions/987",
  amountMinor: 850000,
  currency: "GBP",
  convertedAt,
});
checkPayload("Google Ads (buildGoogleOfflineConversion)", google, [
  "gclid",
  "conversionAction",
  "conversionDateTime",
  "conversionValue",
  "currencyCode",
  "orderId",
  "userIdentifiers",
  "userIdentifiers[].hashedEmail",
  "userIdentifiers[].hashedPhoneNumber",
]);
assertTrue(google.gclid === "Cj0KCQtest-gclid", "gclid passes through");
assertTrue(google.conversionValue === 8500 && google.currencyCode === "GBP", "value in major units + currency");
assertTrue(google.conversionDateTime === "2026-09-20 10:15:30+00:00", "conversionDateTime in Google's format");
assertTrue(google.orderId === "lead_lead_abc123", "orderId derived from the lead id only");
assertTrue(
  google.userIdentifiers.some((u) => u.hashedEmail === expectedEmailHash) && google.userIdentifiers.some((u) => u.hashedPhoneNumber === expectedPhoneHash),
  "email/phone normalized then SHA-256 hashed",
);
const googleSparse = buildGoogleOfflineConversion({ id: "x", phoneE164: null, email: null }, { gclid: "g", conversionAction: "a", amountMinor: 100, currency: "EUR", convertedAt });
assertTrue(googleSparse.userIdentifiers.length === 0, "missing identifiers are omitted, not sent empty");

// ---- TikTok (Events API, CRM source)
const tiktok = buildTikTokConversionEvent(leadWithHealthData, { eventSourceId: "CRM123", ttclid: "E.C.P.test-ttclid", amountMinor: 850000, currency: "GBP", convertedAt });
checkPayload("TikTok Events API (buildTikTokConversionEvent)", tiktok, [
  "event_source",
  "event_source_id",
  "data",
  "data[].event",
  "data[].event_time",
  "data[].event_id",
  "data[].user",
  "data[].user.ttclid",
  "data[].user.email",
  "data[].user.phone",
  "data[].properties",
  "data[].properties.value",
  "data[].properties.currency",
]);
assertTrue(tiktok.data[0].user.ttclid === "E.C.P.test-ttclid", "ttclid passes through");
assertTrue(tiktok.data[0].user.email === expectedEmailHash && tiktok.data[0].user.phone === expectedPhoneHash, "email/phone normalized then SHA-256 hashed");
assertTrue(tiktok.data[0].properties.value === 8500 && tiktok.data[0].event_time === 1789899330, "value in major units, event_time in unix seconds");
const tiktokSparse = buildTikTokConversionEvent({ id: "x", phoneE164: null, email: null }, { eventSourceId: "C", amountMinor: 1, currency: "EUR", convertedAt });
assertTrue(Object.keys(tiktokSparse.data[0].user).length === 0, "missing identifiers/ttclid are omitted, not sent empty");

console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
if (failures > 0) process.exit(1);
