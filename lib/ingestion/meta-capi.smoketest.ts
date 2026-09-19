import "dotenv/config";
import crypto from "node:crypto";
import { buildCapiPayload, type CapiSourceLead } from "./meta-capi";

/* -------------------------------------------------------------------------
 * Task 3.3f — proves `buildCapiPayload`'s allowlist actually holds. Run
 * with: npx tsx lib/ingestion/meta-capi.smoketest.ts
 *
 * The input below is deliberately shaped like a full `Lead` row carrying
 * every kind of clinical/commercial field this pipeline must never leak
 * (`treatmentInterest`, `urgency`, `hasXray`, plus a nested "plan"/"services"
 * blob) — `CapiSourceLead` only declares `id`/`phoneRaw`/`email`, so passing
 * this wider object in is exactly the real call site's shape (leads.ts
 * passes a full `Lead`), and the extra keys must never reach the output.
 * ---------------------------------------------------------------------- */

let failures = 0;

function assertTrue(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ok — ${message}`);
  } else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

const FORBIDDEN_SUBSTRINGS = [
  "treatment",
  "plan",
  "service",
  "urgency",
  "xray",
  "x-ray",
  "diagnosis",
  "procedure",
  "implant",
];

const leadWithTreatmentData = {
  id: "lead_abc123",
  phoneRaw: "+44 7700 900123",
  email: "  Patient@Example.COM  ",
  // Everything below is exactly the kind of data the allowlist must never
  // leak — none of it is in `CapiSourceLead`, so `buildCapiPayload` has no
  // way to read it even though it's sitting right here on the object.
  treatmentInterest: "full_mouth_implants",
  urgency: "as_soon_as_possible",
  hasXray: true,
  fullName: "Jane Doe",
  plan: { title: "Full Mouth Reconstruction", totalMinor: 850000, currency: "GBP" },
  services: ["Implant Placement", "Bone Graft", "Sinus Lift"],
} satisfies CapiSourceLead & Record<string, unknown>;

console.log("Task 3.3f smoke test — buildCapiPayload allowlist\n");

const payload = buildCapiPayload(leadWithTreatmentData, 850000, "GBP", "ctwa.test.clid");
const serialized = JSON.stringify(payload);

console.log("Payload:", JSON.stringify(payload, null, 2), "\n");

console.log("1. No treatment/plan/service data leaked into the payload:");
for (const term of FORBIDDEN_SUBSTRINGS) {
  assertTrue(!serialized.toLowerCase().includes(term), `does not contain "${term}"`);
}

console.log("\n2. Top-level keys are exactly the allowlisted set:");
assertTrue(
  JSON.stringify(Object.keys(payload).sort()) ===
    JSON.stringify(["action_source", "custom_data", "event_id", "event_name", "event_time", "user_data"].sort()),
  "Object.keys(payload) === the fixed allowlist",
);

console.log("\n3. user_data keys are exactly the allowlisted set:");
assertTrue(
  JSON.stringify(Object.keys(payload.user_data).sort()) === JSON.stringify(["ctwa_clid", "em", "ph"].sort()),
  "Object.keys(payload.user_data) === the fixed allowlist",
);

console.log("\n4. custom_data keys are exactly value/currency:");
assertTrue(JSON.stringify(Object.keys(payload.custom_data).sort()) === JSON.stringify(["currency", "value"]), "Object.keys(payload.custom_data) === ['currency', 'value']");

console.log("\n5. Field-level correctness:");
assertTrue(payload.event_name === "Purchase", "event_name === 'Purchase'");
assertTrue(payload.action_source === "system_generated", "action_source === 'system_generated'");
assertTrue(payload.event_id === "lead_lead_abc123", "event_id === 'lead_' + lead.id");
assertTrue(payload.custom_data.value === 8500, "custom_data.value === amountMinor / 100 (850000 -> 8500)");
assertTrue(payload.custom_data.currency === "GBP", "custom_data.currency === the passed currency");
assertTrue(payload.user_data.ctwa_clid === "ctwa.test.clid", "ctwa_clid passes through when provided");

console.log("\n6. Hashing is normalized before sha256 (digits-only phone, lowercased/trimmed email):");
const expectedPhoneHash = crypto.createHash("sha256").update("447700900123").digest("hex");
const expectedEmailHash = crypto.createHash("sha256").update("patient@example.com").digest("hex");
assertTrue(payload.user_data.ph === expectedPhoneHash, "ph === sha256(digits-only phoneRaw)");
assertTrue(payload.user_data.em === expectedEmailHash, "em === sha256(trimmed, lowercased email)");

console.log("\n7. Missing phone/email are simply omitted, not sent as empty/hashed garbage:");
const sparsePayload = buildCapiPayload({ id: "lead_sparse", phoneRaw: null, email: null }, 100, "USD");
assertTrue(!("ph" in sparsePayload.user_data), "no ph key when phoneRaw is null");
assertTrue(!("em" in sparsePayload.user_data), "no em key when email is null");
assertTrue(!("ctwa_clid" in sparsePayload.user_data), "no ctwa_clid key when not provided");

console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
if (failures > 0) process.exit(1);
