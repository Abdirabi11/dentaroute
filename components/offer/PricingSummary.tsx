"use client";

import { useOfferStore, usePricing } from "@/lib/store/offer-store";
import { formatMinor } from "@/lib/pricing";

export function PricingSummary() {
  const pricing = usePricing();
  const headlineDiscountPercent = useOfferStore((s) => s.headlineDiscountPercent);
  const setHeadlineDiscountPercent = useOfferStore((s) => s.setHeadlineDiscountPercent);

  const hasExemptItems = pricing.effectiveDiscountMinor < pricing.headlineDiscountMinor;

  return (
    <div className="space-y-2 rounded border border-zinc-200 p-4">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-zinc-600">Headline discount</label>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={0}
            max={100}
            value={headlineDiscountPercent}
            onChange={(e) => setHeadlineDiscountPercent(Number(e.target.value))}
            className="w-16 rounded border border-zinc-300 px-2 py-1 text-sm"
          />
          <span className="text-sm text-zinc-500">%</span>
        </div>
      </div>

      <div className="flex justify-between text-sm">
        <span className="text-zinc-500">Subtotal</span>
        <span>{formatMinor(pricing.subtotalMinor, pricing.currency)}</span>
      </div>
      <div className="flex justify-between text-sm">
        <span className="text-zinc-500">Effective discount</span>
        <span>−{formatMinor(pricing.effectiveDiscountMinor, pricing.currency)}</span>
      </div>
      {hasExemptItems ? (
        <p className="text-xs text-zinc-400">
          Headline discount would be {formatMinor(pricing.headlineDiscountMinor, pricing.currency)};
          implants and bone grafts are excluded.
        </p>
      ) : null}
      <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-semibold">
        <span>Total</span>
        <span>{formatMinor(pricing.totalMinor, pricing.currency)}</span>
      </div>
    </div>
  );
}
