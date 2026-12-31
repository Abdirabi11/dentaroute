import { getData } from "country-list";

/** What people write that neither name list contains. */
const ALIASES: Record<string, string> = { uk: "GB", england: "GB", scotland: "GB", wales: "GB", "great britain": "GB", usa: "US", america: "US", uae: "AE", holland: "NL", turkey: "TR" };

const key = (name: string) => name.trim().toLowerCase().replace(/^the /, "");

/**
 * Finds the country-list name for a country written in plain English
 * ("United Kingdom" -> "United Kingdom of Great Britain and Northern Ireland
 * (the)"). The lead forms' country dropdowns hold exactly those names.
 */
export function matchCountryName(written: string | null | undefined): string | null {
  if (!written) return null;
  const wanted = key(written);
  const everyday = new Intl.DisplayNames(["en"], { type: "region" });
  const match = getData().find(({ code, name }) => key(name) === wanted || key(everyday.of(code) ?? "") === wanted || ALIASES[wanted] === code);
  return match?.name ?? null;
}
