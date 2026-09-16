import { getServices } from "@/app/actions/definitions";
import { ServicesTable } from "./ServicesTable";

export const dynamic = "force-dynamic";

/** ADMIN-only — `getServices()` itself calls `requireAdminUser()`, so a
 * non-admin who reaches this URL directly gets a clean "Forbidden" thrown
 * from this Server Component, not a rendered page. */
export default async function ServicesPage() {
  const services = await getServices();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Services</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">The treatments a lead can be interested in — attached to a lead as a checklist.</p>
      </div>
      <ServicesTable data={services} />
    </div>
  );
}
