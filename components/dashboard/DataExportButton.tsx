"use client";

import { useState } from "react";

/**
 * Triggers `GET /api/settings/export` (admin-only, clinic-scoped — see
 * that route for the RBAC check) and downloads the response as a JSON
 * file. Reads the server-supplied filename off `Content-Disposition`
 * rather than hardcoding one client-side, so the two never drift apart.
 */
export function DataExportButton() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch("/api/settings/export");

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Export failed");
      }

      const disposition = response.headers.get("Content-Disposition") ?? "";
      const fileName = disposition.match(/filename="([^"]+)"/)?.[1] ?? "clinic-data-export.json";

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={handleExport}
        disabled={isLoading}
        className="rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
      >
        {isLoading ? "Compiling Data…" : "Request Data Export"}
      </button>
      {error ? <span className="text-xs font-medium text-red-600">{error}</span> : null}
    </div>
  );
}
