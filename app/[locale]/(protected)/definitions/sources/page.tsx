import { getSources } from "@/app/actions/definitions";
import { SourcesTable } from "./SourcesTable";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const sources = await getSources();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Sources</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">Where a lead came from — website, campaign, referral, or manual entry.</p>
      </div>
      <SourcesTable data={sources} />
    </div>
  );
}
