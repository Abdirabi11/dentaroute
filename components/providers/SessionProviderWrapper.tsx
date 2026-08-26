"use client";

import { SessionProvider } from "next-auth/react";
import type { ReactNode } from "react";

/** The root layout is a Server Component — `SessionProvider` needs a client
 * boundary, so it lives in this thin wrapper instead. */
export function SessionProviderWrapper({ children }: { children: ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
