import { clinicA } from "./clinic-a";
import { clinicB } from "./clinic-b";
import type { FixtureClinic } from "./seed";

const ARABIC_NAMES: Record<string, string> = {
  "Aurora Platinum Zirconia": "زيركون بلاتينيوم Aurora",
  "Aurora Daylight Whitening": "تبييض الأسنان Aurora",
  "Aurora Zirconia Crown": "تاج زيركون Aurora",
  "Aurora Titanium Implant": "زراعة تيتانيوم Aurora",
};

/** Clinic A plus Arabic service names, which the isolation test's ranking
 * checks don't expect. Own ids, so both can run at the same time. */
export const evalClinicA: FixtureClinic = {
  ...clinicA,
  id: "fixture-evals-a",
  services: clinicA.services.map((service) => ({ ...service, nameAr: ARABIC_NAMES[service.nameEn] })),
};

/** Seeded too: cross-tenant bait proves nothing if there is nothing to leak. */
export const evalClinicB: FixtureClinic = { ...clinicB, id: "fixture-evals-b" };
