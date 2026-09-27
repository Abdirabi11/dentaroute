import { presignMediaRead } from "@/app/actions/media";

/* -------------------------------------------------------------------------
 * Client-side image cache for the doctor's review stack. Patient media is
 * only readable through short-lived presigned URLs (5 minutes, minted one
 * image at a time — lib/services/media.ts), which a browser cache can't key
 * on. So each image is presigned once, downloaded once into an in-memory
 * blob, and every later view — swiping back, the next card, a re-render —
 * reads the local copy with no network round-trip. Prefetching the next
 * cards means an image is usually local before the doctor swipes to it.
 *
 * If the bucket doesn't allow cross-origin GETs (the blob download fails),
 * it falls back to the signed URL itself, pre-warmed into the browser's
 * image cache and transparently re-signed shortly before it expires.
 * Browser-only: import from Client Components.
 * ---------------------------------------------------------------------- */

interface Entry {
  promise: Promise<string>;
  /** Blob URLs never expire; signed-URL fallbacks do. */
  expiresAt: number;
}

const cache = new Map<string, Entry>();
/** Re-sign a fallback URL this long before it actually expires. */
const RESIGN_MARGIN_MS = 30_000;
const PREFETCH_CONCURRENCY = 3;

function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve(); // the <img> itself will surface a real failure
    image.src = url;
  });
}

/** A displayable URL for one image at full resolution (blob URL when possible). */
export function loadMedia(mediaId: string): Promise<string> {
  const hit = cache.get(mediaId);
  if (hit && hit.expiresAt - RESIGN_MARGIN_MS > Date.now()) return hit.promise;

  const entry: Entry = { expiresAt: Number.POSITIVE_INFINITY, promise: Promise.resolve("") };
  entry.promise = (async () => {
    const result = await presignMediaRead({ mediaId, size: "full" });
    if ("error" in result) throw new Error(result.error);
    try {
      const response = await fetch(result.data.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return URL.createObjectURL(await response.blob());
    } catch {
      entry.expiresAt = new Date(result.data.expiresAt).getTime();
      await preloadImage(result.data.url);
      return result.data.url;
    }
  })();
  // A failed load mustn't stick: the next view retries.
  entry.promise.catch(() => {
    if (cache.get(mediaId) === entry) cache.delete(mediaId);
  });
  cache.set(mediaId, entry);
  return entry.promise;
}

const queue: string[] = [];
let active = 0;

function pump(): void {
  while (active < PREFETCH_CONCURRENCY && queue.length > 0) {
    const mediaId = queue.shift() as string;
    active++;
    loadMedia(mediaId)
      .catch(() => undefined)
      .finally(() => {
        active--;
        pump();
      });
  }
}

/** Warms the cache in the background, a few downloads at a time, in the
 * order given (put what's needed soonest first). */
export function prefetchMedia(mediaIds: string[]): void {
  for (const mediaId of mediaIds) {
    const hit = cache.get(mediaId);
    const fresh = hit && hit.expiresAt - RESIGN_MARGIN_MS > Date.now();
    if (!fresh && !queue.includes(mediaId)) queue.push(mediaId);
  }
  pump();
}
