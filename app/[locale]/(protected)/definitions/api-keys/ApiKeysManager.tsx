"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useFormatter } from "next-intl";
import { createApiKey, revokeApiKey, type ApiKeyRow } from "@/app/actions/apikeys";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";
const BUTTON_PRIMARY =
  "rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const BUTTON_GHOST =
  "rounded-full border border-navy-800/20 px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50";

const ROW_COLS = "grid-cols-[1fr_170px_130px_130px_100px_110px]";

/**
 * Shown exactly once, right after a key is generated — there is no way to
 * see this value again afterward (only its bcrypt hash is ever stored, see
 * lib/services/apikeys.ts), so this modal is the entire UI for that fact.
 */
function RawKeyModal({ rawKey, onClose }: { rawKey: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopied(true);
    } catch {
      // Clipboard API can fail (permissions, non-secure context) — the raw
      // key is still visible/selectable in the block below either way.
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/60 p-4">
      <div className="w-full max-w-lg rounded-4xl bg-white p-7 shadow-lux">
        <h2 className="m-0 text-lg font-extrabold text-navy-800">API Key Created</h2>
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-600">
          Please copy this key now. You will not be able to see it again.
        </p>
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5">
          <code className="flex-1 overflow-x-auto whitespace-nowrap text-sm font-bold text-navy-800">{rawKey}</code>
          <button type="button" onClick={handleCopy} className={BUTTON_PRIMARY}>
            {copied ? "Copied!" : "Copy"}
          </button>
        </div>
        <button type="button" onClick={onClose} className={`${BUTTON_GHOST} mt-5 w-full text-center`}>
          I&rsquo;ve copied it — close
        </button>
      </div>
    </div>
  );
}

function StatusBadge({ revokedAt }: { revokedAt: string | null }) {
  return revokedAt ? (
    <span className="inline-flex w-fit items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] text-slate-500">
      Revoked
    </span>
  ) : (
    <span className="inline-flex w-fit items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] text-emerald-600">
      Active
    </span>
  );
}

export function ApiKeysManager({ data }: { data: ApiKeyRow[] }) {
  const format = useFormatter();
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [isCreating, startCreateTransition] = useTransition();

  const dateFormat = (iso: string) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric" });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    startCreateTransition(async () => {
      const result = await createApiKey({ name });
      if ("error" in result) {
        setCreateError(result.error);
        return;
      }
      setRawKey(result.data.rawKey);
      setName("");
    });
  };

  const handleRevoke = (apiKey: ApiKeyRow) => {
    const confirmed = window.confirm(`Revoke "${apiKey.name}"? Any integration using it will stop working immediately.`);
    if (!confirmed) return;
    setRevokeError(null);
    setRevokingId(apiKey.id);
    void revokeApiKey({ id: apiKey.id }).then((result) => {
      setRevokingId(null);
      if ("error" in result) setRevokeError(result.error);
    });
  };

  return (
    <div>
      <form
        onSubmit={handleCreate}
        className="mb-6 flex flex-col items-start gap-3 rounded-4xl border border-dashed border-gold-400/50 bg-[#FBF8F0] p-5 sm:flex-row sm:items-end"
      >
        <div className="w-full flex-1">
          <label htmlFor="apiKeyName" className={FIELD_LABEL}>
            Key name
          </label>
          <input
            id="apiKeyName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Website integration"
            required
            disabled={isCreating}
            className={FIELD_INPUT}
          />
        </div>
        <button type="submit" disabled={isCreating || !name.trim()} className={BUTTON_PRIMARY}>
          {isCreating ? "Generating…" : "Generate New Key"}
        </button>
      </form>
      {createError ? <p className="mb-3 text-xs font-medium text-red-600">{createError}</p> : null}
      {revokeError ? <p className="mb-3 text-xs font-medium text-red-600">{revokeError}</p> : null}

      <div className="overflow-hidden rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Name</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Key</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Created</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Last used</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Status</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Actions</span>
        </div>

        {data.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-slate-400 sm:px-8">No API keys yet — generate one above.</p>
        ) : (
          <ul>
            {data.map((apiKey, i) => (
              <li
                key={apiKey.id}
                className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${
                  i % 2 === 1 ? "bg-[#FAFCFE]" : ""
                } ${i < data.length - 1 ? "border-b border-slate-100" : ""} ${apiKey.revokedAt ? "opacity-60" : ""}`}
              >
                <span className="truncate text-sm font-bold text-navy-800">{apiKey.name}</span>
                <code className="truncate text-[13px] font-semibold text-slate-500">{apiKey.keyPrefix}&hellip;</code>
                <span className="text-[13px] font-semibold text-slate-500 tabular-nums">{dateFormat(apiKey.createdAt)}</span>
                <span className="text-[13px] font-semibold text-slate-500 tabular-nums">
                  {apiKey.lastUsedAt ? dateFormat(apiKey.lastUsedAt) : "Never"}
                </span>
                <StatusBadge revokedAt={apiKey.revokedAt} />
                <span className="flex items-center justify-end">
                  {apiKey.revokedAt ? (
                    <span className="text-xs text-slate-300">—</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevoke(apiKey)}
                      disabled={revokingId === apiKey.id}
                      className="rounded-full border border-red-200 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-red-500 transition hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Revoke
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {rawKey ? <RawKeyModal rawKey={rawKey} onClose={() => setRawKey(null)} /> : null}
    </div>
  );
}
