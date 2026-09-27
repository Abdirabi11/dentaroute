"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { loadMedia } from "@/lib/media-cache";

const MIN_SCALE = 1;
const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
/** Horizontal travel (px) that counts as a swipe to the next/previous image. */
const SWIPE_PX = 60;

interface Transform {
  scale: number;
  x: number;
  y: number;
}

const IDENTITY: Transform = { scale: 1, x: 0, y: 0 };

/**
 * One X-ray/photo, full resolution from the in-memory cache
 * (lib/media-cache.ts). Touch-first: pinch to zoom, drag to pan once
 * zoomed, double-tap to zoom in/out, and — at normal size — swipe left or
 * right for the next/previous image. Trackpad pinch (ctrl + wheel) zooms
 * too, for a doctor at a desk.
 */
export function ZoomableImage({
  mediaId,
  alt,
  onSwipeNext,
  onSwipePrev,
  unavailableLabel,
}: {
  mediaId: string;
  alt: string;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
  unavailableLabel: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [transform, setTransform] = useState<Transform>(IDENTITY);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startDist: number; startScale: number; startX: number; startY: number; origin: Transform } | null>(null);
  const lastTap = useRef(0);

  // Callers key this component by media id, so state starts fresh per image.
  useEffect(() => {
    let cancelled = false;
    loadMedia(mediaId)
      .then((url) => !cancelled && setSrc(url))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [mediaId]);

  const clamp = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const points = [...pointers.current.values()];
    if (points.length === 2) {
      const [a, b] = points;
      gesture.current = { startDist: Math.hypot(a.x - b.x, a.y - b.y), startScale: transform.scale, startX: 0, startY: 0, origin: transform };
    } else if (points.length === 1) {
      gesture.current = { startDist: 0, startScale: transform.scale, startX: e.clientX, startY: e.clientY, origin: transform };
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const points = [...pointers.current.values()];
    const g = gesture.current;
    if (points.length === 2 && g.startDist > 0) {
      const [a, b] = points;
      const scale = clamp(g.startScale * (Math.hypot(a.x - b.x, a.y - b.y) / g.startDist));
      setTransform((t) => (scale === 1 ? IDENTITY : { ...t, scale }));
    } else if (points.length === 1 && g.origin.scale > 1) {
      setTransform({ scale: g.origin.scale, x: g.origin.x + (e.clientX - g.startX), y: g.origin.y + (e.clientY - g.startY) });
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) {
      // Finished a pinch with one finger still down: re-base on it.
      const [rest] = [...pointers.current.values()];
      gesture.current = { startDist: 0, startScale: transform.scale, startX: rest.x, startY: rest.y, origin: transform };
      return;
    }
    gesture.current = null;
    if (!wasSingle || !g) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const moved = Math.hypot(dx, dy) > 10;
    if (!moved) {
      const now = Date.now();
      if (now - lastTap.current < DOUBLE_TAP_MS) {
        setTransform((t) => (t.scale > 1 ? IDENTITY : { scale: DOUBLE_TAP_SCALE, x: 0, y: 0 }));
        lastTap.current = 0;
      } else {
        lastTap.current = now;
      }
      return;
    }
    if (g.origin.scale === 1 && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) onSwipeNext();
      else onSwipePrev();
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey) return; // trackpad pinch arrives as ctrl + wheel
    const scale = clamp(transform.scale * Math.exp(-e.deltaY / 200));
    setTransform((t) => (scale === 1 ? IDENTITY : { ...t, scale }));
  };

  return (
    <div
      className="relative flex h-full w-full touch-none select-none items-center justify-center overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
    >
      {failed ? (
        <span className="text-sm font-semibold text-slate-400">{unavailableLabel}</span>
      ) : src ? (
        // A blob:/presigned URL is not an asset next/image can optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}
          className="max-h-full max-w-full object-contain transition-transform duration-75 will-change-transform"
        />
      ) : (
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-600 border-t-white" aria-hidden="true" />
      )}
    </div>
  );
}
