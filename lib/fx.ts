/* -------------------------------------------------------------------------
 * MOCK FX — static rates, 1 unit of the key currency in GBP. Stands in for
 * the daily rates table (plan-phase4.md §4.6, "FxSnapshot pattern") until
 * one is built. Shared by the attribution rollup and the messaging budget,
 * so both convert with the same numbers.
 * ---------------------------------------------------------------------- */

export const FX_SOURCE = "mock-static";

const MOCK_RATES_TO_GBP: Record<string, number> = {
  GBP: 1,
  EUR: 0.85,
  USD: 0.79,
  TRY: 0.02,
};

/** Rate to convert 1 unit of `from` into `to`, via GBP. Throws on an
 * unknown currency — silently skipping one would under-report money with
 * no visible sign anything was wrong. */
export function fxRate(from: string, to: string): number {
  const fromRate = MOCK_RATES_TO_GBP[from.toUpperCase()];
  const toRate = MOCK_RATES_TO_GBP[to.toUpperCase()];
  if (fromRate === undefined || toRate === undefined) {
    throw new Error(`No FX rate for ${from} → ${to}`);
  }
  return fromRate / toRate;
}

/** Minor → minor conversion. Every currency above uses 2 minor digits. */
export function convertMinor(amountMinor: number, from: string, to: string): number {
  return Math.round(amountMinor * fxRate(from, to));
}
