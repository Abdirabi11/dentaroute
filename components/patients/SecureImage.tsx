"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { presignMediaRead } from "@/app/actions/media";

interface SecureImageProps {
  mediaId: string;
  alt: string;
  className?: string;
}

/**
 * Task 3.1e — every patient media URL is presigned and short-lived (5-minute
 * TTL, plan-phase3.md §3.1's own rule), so nothing renders a stored
 * `storageKey`/URL directly; this component mints one fresh, per mount, by
 * calling the `presignMediaRead` Server Action, then renders a plain
 * `<img>` against it. A grid of N media items therefore makes N independent
 * presign calls (one per mounted `SecureImage`), never a bulk signed-URL
 * list — see lib/services/media.ts's own note on why that's deliberate.
 */
export function SecureImage({ mediaId, alt, className }: SecureImageProps) {
  const t = useTranslations("Patients");
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const result = await presignMediaRead({ mediaId });
      if (cancelled) return;
      if ("error" in result) {
        setFailed(true);
        return;
      }
      setUrl(result.data.url);
    })();

    return () => {
      cancelled = true;
    };
  }, [mediaId]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 text-[10px] font-semibold text-slate-400 ${className ?? ""}`}>
        {t("media.unavailable")}
      </div>
    );
  }

  if (!url) {
    return <div className={`animate-pulse bg-slate-100 ${className ?? ""}`} />;
  }

  // A presigned R2/S3 URL is a fresh, per-request signed origin, not a
  // static asset next/image can optimize/cache against — a plain `<img>`
  // is the correct primitive here.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={className} />;
}
