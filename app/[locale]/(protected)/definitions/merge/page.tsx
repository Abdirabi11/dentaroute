import { requireAdminUser } from "@/lib/session";
import { MergeManager } from "./MergeManager";

export const dynamic = "force-dynamic";

/**
 * ADMIN-only. Unlike every other admin-only /definitions/* page, this one
 * has no service-layer read of its own to piggyback the gate on — its data
 * (`getMergeCandidates`) is fetched client-side, only once an entity type
 * is picked — so the check is explicit here instead.
 */
export default async function MergePage() {
  await requireAdminUser();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Merge Tool</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">
          Consolidate two duplicate definitions into one — every lead, plan, or answer attached to the one you merge away moves to the one you keep.
        </p>
      </div>
      <MergeManager />
    </div>
  );
}
