import { getTeams } from "@/app/actions/definitions";
import { TeamsTable } from "./TeamsTable";

export const dynamic = "force-dynamic";

export default async function TeamsPage() {
  const teams = await getTeams();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Teams</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">Language-grouped agent teams a lead can be routed to.</p>
      </div>
      <TeamsTable data={teams} />
    </div>
  );
}
