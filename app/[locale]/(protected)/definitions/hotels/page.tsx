import { getHotels } from "@/app/actions/definitions";
import { HotelsTable } from "./HotelsTable";

export const dynamic = "force-dynamic";

export default async function HotelsPage() {
  const hotels = await getHotels();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Hotels</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">Partner accommodation offered alongside a treatment plan.</p>
      </div>
      <HotelsTable data={hotels} />
    </div>
  );
}
