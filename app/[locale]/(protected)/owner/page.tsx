import { getOwnerBoard } from "@/app/actions/owner";
import { getThingsToCheck } from "@/app/actions/audit";
import { TrafficLightBoard } from "@/components/owner/TrafficLightBoard";
import { ThingsToCheck } from "@/components/owner/ThingsToCheck";

export const dynamic = "force-dynamic";

/**
 * `/owner` — the clinic owner's Traffic Light Board, with the overnight
 * audit's "Things to check" cards on top. ADMIN-only: both actions call
 * `requireAdminUser()`, and `proxy.ts` lists `/owner` as admin-only.
 */
export default async function OwnerBoardPage() {
  const [board, thingsToCheck] = await Promise.all([getOwnerBoard(), getThingsToCheck()]);
  return <TrafficLightBoard board={board} thingsToCheck={<ThingsToCheck data={thingsToCheck} />} />;
}
