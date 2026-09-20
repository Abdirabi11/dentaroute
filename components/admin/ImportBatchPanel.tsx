"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  getImportProgress,
  pauseImportBatch,
  resumeImportBatch,
  startImportBatch,
  type ImportBatchDto,
  type ImportProgressDto,
} from "@/app/actions/import";

const POLL_INTERVAL_MS = 3000;

const STATUS_STYLE: Record<string, string> = {
  RUNNING: "border-gold-400/60 bg-[#FBF4E4] text-[#7A5A1E]",
  PAUSED: "border-slate-300 bg-slate-50 text-slate-500",
  COMPLETED: "border-emerald-300 bg-emerald-50 text-emerald-700",
  FAILED: "border-red-300 bg-red-50 text-red-600",
  PENDING: "border-slate-300 bg-slate-50 text-slate-500",
};

const STAT_CARD_KEYS: { key: keyof ImportBatchDto; messageKey: string }[] = [
  { key: "totalFetched", messageKey: "fetched" },
  { key: "totalCreated", messageKey: "created" },
  { key: "totalSkipped", messageKey: "skipped" },
  { key: "totalErrored", messageKey: "errored" },
];

interface ImportBatchPanelProps {
  initialProgress: ImportProgressDto;
}

/**
 * Polls `getImportProgress` every 3s while the current batch is `RUNNING` —
 * a self-scheduling `setTimeout` (not `setInterval`) so a slow request
 * can't stack a second one on top of it, and stops scheduling the moment
 * the batch leaves `RUNNING` (paused/completed/failed/none) so this page
 * doesn't keep hitting the DB once there's nothing left to watch.
 */
export function ImportBatchPanel({ initialProgress }: ImportBatchPanelProps) {
  const t = useTranslations("Import");
  // `batch.status`/`record.entityType` are plain `string` fields (app/actions/
  // import.ts), not literal unions, so these are literal-key lookup maps
  // with a raw fallback — same shape as every other status/type lookup in
  // this i18n pass (e.g. OperationsListTable.tsx's own `statusLabel`).
  const statusLabel: Record<string, string> = {
    RUNNING: t("status.RUNNING"),
    PAUSED: t("status.PAUSED"),
    COMPLETED: t("status.COMPLETED"),
    FAILED: t("status.FAILED"),
    PENDING: t("status.PENDING"),
  };
  const statCardLabel: Record<string, string> = {
    totalFetched: t("statCards.fetched"),
    totalCreated: t("statCards.created"),
    totalSkipped: t("statCards.skipped"),
    totalErrored: t("statCards.errored"),
  };
  const entityTypeLabel: Record<string, string> = {
    LEAD: t("entityType.LEAD"),
    PATIENT: t("entityType.PATIENT"),
  };
  const [progress, setProgress] = useState(initialProgress);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    const next = await getImportProgress();
    setProgress(next);
    return next;
  }, []);

  useEffect(() => {
    if (progress.batch?.status !== "RUNNING") return;

    timeoutRef.current = setTimeout(async () => {
      await refresh();
    }, POLL_INTERVAL_MS);

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [progress, refresh]);

  const handleStart = () => {
    setActionError(null);
    startTransition(async () => {
      const result = await startImportBatch({});
      if ("error" in result) {
        setActionError(result.error);
        return;
      }
      await refresh();
    });
  };

  const handlePause = (id: string) => {
    setActionError(null);
    startTransition(async () => {
      const result = await pauseImportBatch({ id });
      if ("error" in result) {
        setActionError(result.error);
        return;
      }
      await refresh();
    });
  };

  const handleResume = (id: string) => {
    setActionError(null);
    startTransition(async () => {
      const result = await resumeImportBatch({ id });
      if ("error" in result) {
        setActionError(result.error);
        return;
      }
      await refresh();
    });
  };

  const { batch, erroredRecords, duplicateRecords } = progress;
  const canStart = !batch || batch.status === "COMPLETED" || batch.status === "FAILED";

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="m-0 text-lg font-extrabold text-navy-800">{t("migrationTitle")}</h2>
            {batch ? (
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] ${
                  STATUS_STYLE[batch.status] ?? STATUS_STYLE.PENDING
                }`}
              >
                {statusLabel[batch.status] ?? batch.status}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {canStart ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={isPending}
                className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
              >
                {t("startButton")}
              </button>
            ) : null}
            {batch?.status === "RUNNING" ? (
              <button
                type="button"
                onClick={() => handlePause(batch.id)}
                disabled={isPending}
                className="rounded-full border border-navy-800/20 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-navy-800 transition hover:bg-navy-50 disabled:opacity-50"
              >
                {t("pauseButton")}
              </button>
            ) : null}
            {batch?.status === "PAUSED" ? (
              <button
                type="button"
                onClick={() => handleResume(batch.id)}
                disabled={isPending}
                className="rounded-full border border-navy-800/20 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-navy-800 transition hover:bg-navy-50 disabled:opacity-50"
              >
                {t("resumeButton")}
              </button>
            ) : null}
          </div>
        </div>

        {actionError ? <p className="mb-4 text-xs font-medium text-red-600">{actionError}</p> : null}

        {batch ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STAT_CARD_KEYS.map(({ key, messageKey }) => (
              <div key={key} className="rounded-2xl border border-slate-100 bg-[#FAFCFE] p-4">
                <p className="m-0 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">{statCardLabel[messageKey]}</p>
                <p className="m-0 mt-1 text-2xl font-extrabold text-navy-800 tabular-nums">{batch[key]}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">{t("noImportYet")}</p>
        )}
      </div>

      {batch && (erroredRecords.length > 0 || duplicateRecords.length > 0) ? (
        <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
          <h3 className="m-0 mb-5 text-sm font-extrabold uppercase tracking-[.12em] text-navy-800">{t("needsReviewTitle")}</h3>

          {duplicateRecords.length > 0 ? (
            <div className="mb-6">
              <p className="m-0 mb-3 text-xs font-bold uppercase tracking-[.14em] text-slate-400">
                {t("skippedDuplicateLabel", { count: duplicateRecords.length })}
              </p>
              <ul className="flex flex-col gap-2">
                {duplicateRecords.map((record) => (
                  <li
                    key={record.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-[#FAFCFE] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="m-0 text-sm font-bold text-navy-800">
                        {entityTypeLabel[record.entityType] ?? record.entityType} — external id{" "}
                        <span className="font-mono text-[13px]">{record.externalId}</span>
                      </p>
                      <p className="m-0 text-xs text-slate-500">
                        {record.matchedPatient
                          ? t("matchesExistingPatient", {
                              name: `${record.matchedPatient.firstName} ${record.matchedPatient.lastName}`,
                              contact: record.matchedPatient.phone || record.matchedPatient.email || t("noContactOnFile"),
                            })
                          : t("matchedUnresolvable")}
                      </p>
                    </div>
                    <Link
                      href="/definitions/merge"
                      className="flex-shrink-0 rounded-full border border-navy-800/20 px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
                    >
                      {t("reviewInMergeTool")}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {erroredRecords.length > 0 ? (
            <div>
              <p className="m-0 mb-3 text-xs font-bold uppercase tracking-[.14em] text-slate-400">
                {t("erroredLabel", { count: erroredRecords.length })}
              </p>
              <ul className="flex flex-col gap-2">
                {erroredRecords.map((record) => (
                  <li key={record.id} className="rounded-2xl border border-red-100 bg-red-50/60 px-4 py-3">
                    <p className="m-0 text-sm font-bold text-navy-800">
                      {entityTypeLabel[record.entityType] ?? record.entityType} — external id{" "}
                      <span className="font-mono text-[13px]">{record.externalId}</span>
                    </p>
                    <p className="m-0 text-xs text-red-600">{record.errorMessage}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
