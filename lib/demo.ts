/* -------------------------------------------------------------------------
 * The public demo account. Its credentials are published on purpose (login
 * page, README), so anyone can sign in as an ADMIN of the demo clinic.
 *
 * Guards are keyed on the demo *clinic*, not the demo user's email: that
 * also covers every other user in the tenant, and work with no signed-in
 * user at all (cron-sent reminders). The clinic's id is fixed so the check
 * needs no database lookup; scripts/seed-demo.ts creates it with this id.
 *
 * Dependency-free, so the client-side login form can import it too.
 * ---------------------------------------------------------------------- */

export const DEMO_EMAIL = "demo@dentaloffer.demo";
export const DEMO_PASSWORD = "DemoClinic2026!";
export const DEMO_CLINIC_ID = "demo-clinic";

export function isDemoClinic(clinicId: string): boolean {
  return clinicId === DEMO_CLINIC_ID;
}

/** Throws a friendly error when `clinicId` is the demo clinic.
 * `createSafeAction` turns it into the `{ error }` the UI already shows. */
export function assertNotDemoClinic(clinicId: string, feature: string): void {
  if (isDemoClinic(clinicId)) {
    throw new Error(`${feature} is disabled in the shared demo account, so it keeps working for everyone.`);
  }
}
