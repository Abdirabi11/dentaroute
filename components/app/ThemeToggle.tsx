"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";

// There's nothing to subscribe to — mount status never changes after it
// happens — so this never notifies. `useSyncExternalStore` still gives the
// right value at the right time on its own: the server snapshot (`false`)
// on both the server render and the client's first (hydrating) render, then
// the client snapshot (`true`) from the immediate post-hydration re-render
// React schedules for exactly this hook. That's the same "unselected until
// a moment after the first paint" behavior a `useState` + `useEffect(() =>
// setMounted(true), [])` pair gives, without a setState call inside the
// effect body — which is its own flagged anti-pattern (cascading renders).
function subscribe() {
  return () => {};
}
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const ICON_PROPS = {
  width: 14,
  height: 14,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function SunIcon() {
  return (
    <svg {...ICON_PROPS} aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg {...ICON_PROPS} aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    </svg>
  );
}

function SystemIcon() {
  return (
    <svg {...ICON_PROPS} aria-hidden="true">
      <rect x="2" y="4" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

// `value` doubles as the key into the "Theme" message namespace (`t(value)`
// below) — labels aren't listed here since `useTranslations` is a hook and
// can't be called at module scope.
const THEME_OPTIONS = [
  { value: "light", Icon: SunIcon },
  { value: "dark", Icon: MoonIcon },
  { value: "system", Icon: SystemIcon },
] as const;

/**
 * `next-themes`' `theme` is `undefined` until it reads `localStorage` on
 * mount — rendering based on it before then would show one thing during
 * SSR/the client's first render and another a moment later, exactly the
 * hydration-mismatch class of bug fixed for the Case ID generator
 * (lib/store/offer-store.ts). The `mounted` guard keeps every option
 * looking "unselected" until after that first render, which matches the
 * server's own output — the real selected state then appears a moment
 * later via a normal effect-driven update, not something hydration diffs.
 */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const t = useTranslations("Theme");

  return (
    <div
      role="radiogroup"
      aria-label={t("groupLabel")}
      className="flex items-center gap-0.5 rounded-full border border-slate-200 bg-slate-50 p-0.5 dark:border-border dark:bg-muted"
    >
      {THEME_OPTIONS.map(({ value, Icon }) => {
        const active = mounted && theme === value;
        const label = t(value);
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
              active
                ? "bg-navy-800 text-gold-300"
                : "text-slate-400 hover:text-navy-800 dark:text-muted-foreground dark:hover:text-foreground"
            }`}
          >
            <Icon />
          </button>
        );
      })}
    </div>
  );
}
