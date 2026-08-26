import type { ReactNode } from "react";
import { AppHeader } from "@/components/app/AppHeader";

/**
 * Shared shell for every authenticated route. `(protected)` is a route
 * group — it doesn't appear in the URL, so `dashboard/page.tsx` and
 * `settings/page.tsx` underneath still serve at exactly `/dashboard` and
 * `/settings`, matching `proxy.ts`'s matcher, while sharing this one header.
 */
export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#EEF2F7] dark:bg-background">
      <AppHeader />
      <div className="flex-1">{children}</div>
    </div>
  );
}
