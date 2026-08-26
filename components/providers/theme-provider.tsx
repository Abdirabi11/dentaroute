"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

/**
 * Thin client wrapper around `next-themes`, same pattern as
 * `SessionProviderWrapper.tsx` — the root layout is a Server Component, and
 * `next-themes` needs a client boundary. `attribute="class"` toggles a
 * `.dark` class on `<html>` (see the `@custom-variant dark` line this adds
 * to app/globals.css); `next-themes` writes that class via a blocking
 * inline script before React hydrates, so it's always correct on first
 * paint — no flash of the wrong theme, and nothing for this app's own code
 * to get wrong at hydration time.
 */
export function ThemeProvider({ children, ...props }: ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
