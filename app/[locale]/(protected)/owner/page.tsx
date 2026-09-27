import { getOwnerBoard } from "@/app/actions/owner";
import { TrafficLightBoard } from "@/components/owner/TrafficLightBoard";

export const dynamic = "force-dynamic";

/**
 * `/owner` — the clinic owner's Traffic Light Board. ADMIN-only: the action
 * calls `requireAdminUser()`, and `proxy.ts` lists `/owner` as admin-only.
 */
export default async function OwnerBoardPage() {
  const board = await getOwnerBoard();
  return <TrafficLightBoard board={board} />;
}
