"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

/**
 * Admin-only clinic data export (app/api/tenant/export/route.ts). Posts to
 * the endpoint, then opens the pre-signed S3 URL it returns to start the
 * browser download — the export payload itself never passes through this
 * component, only the short-lived URL pointing at it.
 */
export function DataExportButton() {
  const t = useTranslations("Settings");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setError(null);
    setIsPending(true);
    try {
      const res = await fetch("/api/tenant/export", { method: "POST" });
      if (!res.ok) {
        const message = await res.text();
        throw new Error(message || t("exportButton.exportFailed"));
      }

      const { url, fileName } = (await res.json()) as { url: string; fileName: string };

      // The pre-signed URL's `ResponseContentDisposition` (lib/s3.ts)
      // already forces a download via the response header, so this anchor
      // doesn't need to render — it only needs a synthetic click.
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("exportButton.exportFailed"));
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={handleExport}
        disabled={isPending}
        className="rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isPending ? t("exportButton.preparingButton") : t("exportButton.exportButton")}
      </button>
      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
    </div>
  );
}
