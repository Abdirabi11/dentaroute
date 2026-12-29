import { getOwnerBoard } from "@/app/actions/owner";
import { getThingsToCheck } from "@/app/actions/audit";
import { getMoneyOnTable } from "@/app/actions/rescue";
import { TrafficLightBoard } from "@/components/owner/TrafficLightBoard";
import { ThingsToCheck } from "@/components/owner/ThingsToCheck";
import { MoneyOnTableWidget } from "@/components/owner/MoneyOnTableWidget";

export const dynamic = "force-dynamic";

/**
 * `/owner` — the clinic owner's Traffic Light Board, with the overnight
 * audit's "Things to check" cards on top and "Money on the table" below the
 * counters. ADMIN-only: every action here calls
 * `requireAdminUser()`, and `proxy.ts` lists `/owner` as admin-only.
 */
export default async function OwnerBoardPage() {
  const [board, thingsToCheck, moneyOnTable] = await Promise.all([getOwnerBoard(), getThingsToCheck(), getMoneyOnTable()]);
  return (
    <TrafficLightBoard
      board={board}
      thingsToCheck={<ThingsToCheck data={thingsToCheck} />}
      moneyOnTable={<MoneyOnTableWidget data={moneyOnTable} />}
    />
  );
}
