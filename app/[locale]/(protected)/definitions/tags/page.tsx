import { getTags } from "@/app/actions/definitions";
import { TagsTable } from "./TagsTable";

export const dynamic = "force-dynamic";

export default async function TagsPage() {
  const tags = await getTags();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Tags</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">
          Free-form labels a lead can carry — campaigns, events, routing hints. Attach them from a lead&apos;s own page.
        </p>
      </div>
      <TagsTable data={tags} />
    </div>
  );
}
