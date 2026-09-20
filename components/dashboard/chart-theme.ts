"use client";

import { useTheme } from "next-themes";

/**
 * recharts renders to real SVG/inline-`style` props, not `className` — its
 * colors can't pick up Tailwind's `dark:` variant the way the rest of this
 * app's markup does (see globals.css's own `@custom-variant dark` note on
 * how that variant is even wired up). This is what
 * `StatusBarChart`/`PipelineTrendChart`/`AgentPerformanceChart` read
 * instead of hardcoding one fixed, light-only hex palette each.
 *
 * Every value below except `brandFill` is the exact hex globals.css's own
 * `:root`/`.dark` blocks already define for `--muted-foreground`/`--border`/
 * `--card`/`--foreground` — kept as plain hex literals rather than
 * `var(--x)` references so `Cell`/`Bar`/`Line` props (which need a real
 * color string, not everywhere recharts accepts a CSS var reliably) can use
 * the same palette uniformly.
 */
export interface DashboardChartColors {
  /** Bolder tick label (a chart's own category axis, e.g. status/agent
   * name). */
  tick: string;
  /** Lighter tick label (a numeric axis). */
  tickMuted: string;
  axisLine: string;
  grid: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipLabel: string;
  tooltipShadow: string;
  /** Bar-hover highlight behind a `<Tooltip cursor>`. */
  cursorFill: string;
  /**
   * The navy brand ink used for a couple of specific shape fills (a bar, a
   * line's data dots) — unlike every other color above, this can't just
   * follow `--foreground`/`--muted-foreground`: those are *text* colors,
   * and this app's own brand navy/gold palette is deliberately NOT part of
   * the light/dark token swap (globals.css's own note on why). Navy-800 as
   * a *filled shape* sitting on this same chart's now-dark `--card`
   * background has almost no contrast — both are near-black navy — which
   * no text-color token fixes. Swapped to the brand palette's own lighter
   * `navy-400` in dark mode instead: same hue family (still reads as "the
   * clinic's navy"), real contrast against a dark card.
   */
  brandFill: string;
}

const LIGHT: DashboardChartColors = {
  tick: "#64748B",
  tickMuted: "#94A3B8",
  axisLine: "#E4EAF2",
  grid: "#EEF2F7",
  tooltipBg: "#FFFFFF",
  tooltipBorder: "#E4EAF2",
  tooltipLabel: "#0B1F3A",
  tooltipShadow: "0 12px 24px -12px rgba(11,31,58,.25)",
  cursorFill: "rgba(11,31,58,0.04)",
  brandFill: "#0B1F3A",
};

const DARK: DashboardChartColors = {
  tick: "#93A2C0",
  tickMuted: "#6B7FA0",
  axisLine: "#253150",
  grid: "#253150",
  tooltipBg: "#101A2E",
  tooltipBorder: "#253150",
  tooltipLabel: "#E7ECF5",
  tooltipShadow: "0 12px 24px -12px rgba(0,0,0,.55)",
  cursorFill: "rgba(231,236,245,0.06)",
  brandFill: "#5B7FA6",
};

/** `resolvedTheme` (not `theme`) — resolves a "system" preference to the
 * OS's actual current setting, matching what's really painted on screen
 * (same distinction `ThemeToggle.tsx`'s own `theme === value` active-state
 * check cares about, just read from the other side of that same setting).
 * `undefined` pre-mount (next-themes hasn't read `localStorage`/the OS
 * preference yet) falls back to `LIGHT` — matching the server's own
 * first-render output, same reasoning `ThemeToggle.tsx`'s `mounted` guard
 * already documents; recharts needs a real DOM to measure into regardless
 * (`ResponsiveContainer`), so there's no meaningful first paint for these
 * colors to mismatch against. */
export function useChartTheme(): DashboardChartColors {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "dark" ? DARK : LIGHT;
}
