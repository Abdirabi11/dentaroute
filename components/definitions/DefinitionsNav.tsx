"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

export interface DefinitionsNavLink {
  href: string;
  label: string;
}

/** Vertical sidebar for /definitions/*, mirroring AppHeader.tsx's own
 * active-link convention (`pathname === href || pathname?.startsWith`).
 * `links` arrive already translated from `layout.tsx` (a Server
 * Component); only this file's own "Definitions" heading needs its own
 * `useTranslations` call, since it isn't part of that array. */
export function DefinitionsNav({ links }: { links: DefinitionsNavLink[] }) {
  const pathname = usePathname();
  const t = useTranslations("Definitions");

  return (
    <nav className="w-48 shrink-0">
      <span className="mb-3 block px-3 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">{t("navHeading")}</span>
      <ul className="flex flex-col gap-1">
        {links.map((link) => {
          const active = pathname === link.href || pathname?.startsWith(`${link.href}/`);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                className={`block rounded-lg px-3 py-2 text-sm font-bold transition ${
                  active ? "bg-navy-800 text-white" : "text-slate-500 hover:bg-navy-50 hover:text-navy-800"
                }`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
