import { getDoctors } from "@/app/actions/definitions";
import { DoctorsTable } from "./DoctorsTable";

export const dynamic = "force-dynamic";

/** ADMIN-only — see services/page.tsx's own note on `getServices()`; same
 * pattern here via `getDoctors()`. */
export default async function DoctorsPage() {
  const doctors = await getDoctors();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Doctors</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">Clinicians a treatment plan can be attributed to.</p>
      </div>
      <DoctorsTable data={doctors} />
    </div>
  );
}
