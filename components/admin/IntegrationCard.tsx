import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";

export interface IntegrationDef {
  key: string;
  name: string;
  description: string;
  icon: LucideIcon;
  status: "active" | "comingSoon";
  /** Only meaningful when `status === "active"` — a `comingSoon` card is
   * never a link, even if this happened to be set. */
  href?: string;
}

const ICON_WRAP_ACTIVE = "bg-navy-50 text-navy-800 dark:bg-muted dark:text-foreground";
const ICON_WRAP_DISABLED = "bg-slate-100 text-slate-300 dark:bg-muted/50 dark:text-muted-foreground/40";

const NAME_ACTIVE = "text-navy-800 dark:text-foreground";
const NAME_DISABLED = "text-slate-400 dark:text-muted-foreground";

/**
 * Task (Integrations Hub) Step 2 — one app-store-style tile. Deliberately a
 * plain Server Component (a real `<Link>` for the active state, a plain
 * `<div>` for `comingSoon`) — the only interactivity is the hover effect,
 * which is pure CSS and needs no client JS.
 */
export async function IntegrationCard({ integration }: { integration: IntegrationDef }) {
  const t = await getTranslations("Integrations");
  const Icon = integration.icon;
  const isActive = integration.status === "active";

  const cardClass = `group flex flex-col items-center gap-3 rounded-2xl border p-6 text-center transition ${
    isActive
      ? "border-slate-100 bg-white hover:-translate-y-0.5 hover:shadow-md dark:border-border dark:bg-card dark:hover:bg-muted"
      : "cursor-not-allowed border-dashed border-slate-200 bg-slate-50/60 dark:border-border dark:bg-muted/10"
  }`;

  const body = (
    <>
      <span className={`flex h-14 w-14 items-center justify-center rounded-2xl transition ${isActive ? ICON_WRAP_ACTIVE : ICON_WRAP_DISABLED}`}>
        <Icon size={26} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className="flex flex-col gap-1">
        <span className={`text-sm font-bold ${isActive ? NAME_ACTIVE : NAME_DISABLED}`}>{integration.name}</span>
        <span className="text-xs text-slate-400 dark:text-muted-foreground">{integration.description}</span>
      </span>
      {!isActive ? (
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[.12em] text-slate-400 dark:bg-muted dark:text-muted-foreground">
          {t("comingSoonBadge")}
        </span>
      ) : null}
    </>
  );

  if (isActive && integration.href) {
    return (
      <Link href={integration.href} className={cardClass}>
        {body}
      </Link>
    );
  }

  return (
    <div className={cardClass} aria-disabled="true">
      {body}
    </div>
  );
}
