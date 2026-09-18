import { listDuplicateCandidates, type DuplicateCandidateDto } from "@/app/actions/duplicates";
import { PatientsSectionTabs } from "@/components/patients/PatientsSectionTabs";
import { DuplicateComparePanel } from "@/components/patients/DuplicateComparePanel";

export const dynamic = "force-dynamic";

// Mirrors `lib/services/duplicates.ts`'s own `PairSignals` shape exactly —
// kept local to this display-only helper rather than exported from that
// service file, since nothing else needs the type, only this page's own
// human-readable rendering of it.
interface PairSignals {
  exactPhone?: boolean;
  passportMatch?: boolean;
  exactEmail?: boolean;
  birthDateNameMatch?: boolean;
  countryNameMatch?: boolean;
}

const SIGNAL_LABELS: { key: keyof PairSignals; label: string }[] = [
  { key: "exactPhone", label: "Exact phone number" },
  { key: "passportMatch", label: "Exact passport number" },
  { key: "exactEmail", label: "Exact email" },
  { key: "birthDateNameMatch", label: "Same date of birth + similar name" },
  { key: "countryNameMatch", label: "Same country + similar name" },
];

/** Task 3.2d, Step 3.3 — "the exact signals that triggered it (e.g.,
 * 'Matched on exact phone number')." `signals` comes back as `unknown`
 * from the Server Action (it's a `Json` column) — narrowed defensively
 * here since nothing guarantees its shape beyond what this app itself
 * wrote into it. */
function describeSignals(signals: unknown): string {
  if (!signals || typeof signals !== "object") return "Matched";
  const matched = SIGNAL_LABELS.filter(({ key }) => (signals as PairSignals)[key]).map(({ label }) => label);
  return matched.length > 0 ? `Matched on: ${matched.join(", ")}` : "Matched";
}

function CandidateRow({ candidate }: { candidate: DuplicateCandidateDto }) {
  return (
    <li>
      <details className="group rounded-3xl bg-white shadow-card open:shadow-lg">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-col">
            <span className="text-sm font-bold text-navy-800">
              {candidate.patientA.firstName} {candidate.patientA.lastName}
              <span className="mx-2 font-normal text-slate-400">vs</span>
              {candidate.patientB.firstName} {candidate.patientB.lastName}
            </span>
            <span className="text-xs text-slate-400">{describeSignals(candidate.signals)}</span>
          </div>
          <span className="shrink-0 rounded-full bg-navy-50 px-3 py-1 text-xs font-bold text-navy-800">Score {candidate.score}</span>
        </summary>
        <div className="border-t border-slate-100 px-6 py-5">
          <DuplicateComparePanel candidate={candidate} />
        </div>
      </details>
    </li>
  );
}

/**
 * Task 3.2d, Step 3 — the review queue. ADMIN-only (`listDuplicateCandidates`
 * itself calls `requireAdminUser`, matching `/patients/duplicates` in
 * proxy.ts's `ADMIN_ONLY_PATH_PREFIXES`). List-on-left/detail-on-right
 * rendered as native `<details>` accordions instead — the plan's own
 * offered alternative — since it needs no extra client-side "which
 * candidate is selected" state at all.
 */
export default async function DuplicatesQueuePage() {
  const candidates = await listDuplicateCandidates("PENDING");

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">CRM</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Duplicate Review Queue</h1>
      </div>

      <PatientsSectionTabs active="duplicates" showAdminTabs />

      <p className="mb-4 text-sm font-semibold text-slate-500">
        {candidates.length} pending candidate{candidates.length === 1 ? "" : "s"}
      </p>

      {candidates.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="text-sm font-semibold text-slate-500">No pending duplicates to review.</span>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {candidates.map((candidate) => (
            <CandidateRow key={candidate.id} candidate={candidate} />
          ))}
        </ul>
      )}
    </main>
  );
}
