"use client";

import { useRef, useState, useTransition } from "react";
import { getMergeCandidates, mergeDefinitions } from "@/app/actions/merge";
import { MERGEABLE_ENTITY_TYPES, type MergeableEntityType } from "@/lib/validation/crm";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const BUTTON_DANGER =
  "rounded-full bg-red-600 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50";

const ENTITY_TYPE_LABELS: Record<MergeableEntityType, string> = {
  Stage: "Stages",
  Source: "Sources",
  Team: "Teams",
  CountrySetting: "Countries",
  Hotel: "Hotels",
  MedicalQuestion: "Medical Questions",
  Service: "Services",
  Doctor: "Doctors",
  Hospital: "Hospitals",
};

interface MergeCandidate {
  id: string;
  label: string;
}

/**
 * `entityType` drives a client-side fetch of that type's active records
 * (Step 3's own spec — "when the user selects an Entity Type, fetch the
 * active records"), not a server-side preload — there's no sensible
 * default type to preload before the admin has chosen one.
 */
export function MergeManager() {
  const [entityType, setEntityType] = useState<MergeableEntityType | "">("");
  const [candidates, setCandidates] = useState<MergeCandidate[]>([]);
  const [survivorId, setSurvivorId] = useState("");
  const [loserId, setLoserId] = useState("");
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Tracks which entity type the in-flight fetch below was requested for —
  // an event handler firing an async request (not a `useEffect`, which
  // React Compiler flags for synchronous `setState` calls: see
  // react-hooks/set-state-in-effect) still needs some way to ignore a
  // stale response if the admin switches entity type again before the
  // first fetch resolves.
  const latestRequestRef = useRef<MergeableEntityType | "">("");

  const handleEntityTypeChange = (value: string) => {
    const nextType = value as MergeableEntityType | "";
    latestRequestRef.current = nextType;

    setEntityType(nextType);
    setSurvivorId("");
    setLoserId("");
    setMergeError(null);
    setSuccessMessage(null);
    setLoadError(null);

    if (!nextType) {
      setCandidates([]);
      return;
    }

    setIsLoadingCandidates(true);
    getMergeCandidates(nextType)
      .then((rows) => {
        if (latestRequestRef.current === nextType) setCandidates(rows);
      })
      .catch((err: unknown) => {
        if (latestRequestRef.current === nextType) {
          setLoadError(err instanceof Error ? err.message : "Failed to load records");
        }
      })
      .finally(() => {
        if (latestRequestRef.current === nextType) setIsLoadingCandidates(false);
      });
  };

  const survivorLabel = candidates.find((c) => c.id === survivorId)?.label;
  const loserLabel = candidates.find((c) => c.id === loserId)?.label;
  const canMerge = !!entityType && !!survivorId && !!loserId && survivorId !== loserId;

  const handleMerge = () => {
    if (!entityType || !survivorLabel || !loserLabel) return;

    // A native `confirm()` on top of the always-visible red warning box
    // below — same double-gate every other destructive action in this app
    // uses (DeleteTreatmentButton, deleteUser, DefinitionTable's own
    // archive button), and this one moves/archives more data at once than
    // any of those.
    const confirmed = window.confirm(
      `This cannot be undone. Merge "${loserLabel}" into "${survivorLabel}"? All of "${loserLabel}"'s records will move to "${survivorLabel}", and "${loserLabel}" will be archived.`,
    );
    if (!confirmed) return;

    setMergeError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const result = await mergeDefinitions({ entityType, survivorId, loserId });
      if ("error" in result) {
        setMergeError(result.error);
        return;
      }
      setSuccessMessage(
        `Merged successfully — ${result.data.movedCount} record${result.data.movedCount === 1 ? "" : "s"} moved to "${survivorLabel}". "${loserLabel}" is now archived.`,
      );
      setCandidates((prev) => prev.filter((c) => c.id !== loserId));
      setLoserId("");
    });
  };

  return (
    <div className="max-w-2xl rounded-4xl bg-white p-7 shadow-card">
      <div className="flex flex-col gap-5">
        <div>
          <label htmlFor="mergeEntityType" className={FIELD_LABEL}>
            1. Entity type
          </label>
          <select
            id="mergeEntityType"
            value={entityType}
            onChange={(e) => handleEntityTypeChange(e.target.value)}
            className={FIELD_INPUT}
          >
            <option value="">Select a type…</option>
            {MERGEABLE_ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {ENTITY_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>

        {loadError ? <p className="text-xs font-medium text-red-600">{loadError}</p> : null}

        <div>
          <label htmlFor="mergeSurvivor" className={FIELD_LABEL}>
            2. Survivor — the record to keep
          </label>
          <select
            id="mergeSurvivor"
            value={survivorId}
            onChange={(e) => setSurvivorId(e.target.value)}
            disabled={!entityType || isLoadingCandidates}
            className={FIELD_INPUT}
          >
            <option value="">{isLoadingCandidates ? "Loading…" : "Select a record…"}</option>
            {candidates
              .filter((c) => c.id !== loserId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
          </select>
        </div>

        <div>
          <label htmlFor="mergeLoser" className={FIELD_LABEL}>
            3. Loser — the record to merge away and archive
          </label>
          <select
            id="mergeLoser"
            value={loserId}
            onChange={(e) => setLoserId(e.target.value)}
            disabled={!entityType || isLoadingCandidates}
            className={FIELD_INPUT}
          >
            <option value="">{isLoadingCandidates ? "Loading…" : "Select a record…"}</option>
            {candidates
              .filter((c) => c.id !== survivorId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
          </select>
        </div>

        {survivorLabel && loserLabel ? (
          <div className="rounded-2xl border-2 border-red-300 bg-red-50 px-5 py-4">
            <p className="m-0 text-sm font-bold text-red-700">
              All records attached to &ldquo;{loserLabel}&rdquo; will be moved to &ldquo;{survivorLabel}&rdquo;. &ldquo;{loserLabel}
              &rdquo; will be archived.
            </p>
            <p className="mt-1.5 text-xs font-semibold text-red-600">This cannot be undone.</p>
          </div>
        ) : null}

        {mergeError ? <p className="text-xs font-medium text-red-600">{mergeError}</p> : null}
        {successMessage ? <p className="text-xs font-semibold text-emerald-600">{successMessage}</p> : null}

        <button type="button" onClick={handleMerge} disabled={!canMerge || isPending} className={BUTTON_DANGER}>
          {isPending ? "Merging…" : "Merge Records"}
        </button>
      </div>
    </div>
  );
}
