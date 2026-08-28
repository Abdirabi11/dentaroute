"use client";

import { useOfferStore, usePricing } from "@/lib/store/offer-store";
import { formatMinor } from "@/lib/pricing";

export function PricingSummary() {
  const pricing = usePricing();
  const headlineDiscountPercent = useOfferStore((s) => s.headlineDiscountPercent);
  const setHeadlineDiscountPercent = useOfferStore((s) => s.setHeadlineDiscountPercent);

  const hasExemptItems = pricing.effectiveDiscountMinor < pricing.headlineDiscountMinor;

  return (
    <div className="flex justify-end">
      <section className="w-full max-w-[440px] rounded-[26px] bg-[linear-gradient(160deg,#12325C,#0B1F3A_58%,#071427)] px-8 py-8 shadow-[0_26px_50px_-26px_rgba(11,31,58,.6)]">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="m-0 text-[11px] font-bold uppercase tracking-[.24em] text-gold-300/90">
            Financial Summary
          </h2>
          <label className="flex items-center gap-1.5">
            <input
              type="number"
              min={0}
              max={100}
              value={headlineDiscountPercent}
              onChange={(e) => setHeadlineDiscountPercent(Number(e.target.value))}
              className="w-14 rounded-md border border-white/20 bg-white/10 px-2 py-1 text-right text-xs font-bold text-white focus:border-mint-300 focus:outline-none"
            />
            <span className="text-xs font-medium text-white/50">% off</span>
          </label>
        </div>

        <div className="flex items-baseline justify-between border-b border-white/15 pb-3.5">
          <span className="text-sm font-medium text-white/70">Subtotal</span>
          <span className="text-[17px] font-bold tabular-nums text-white">
            {formatMinor(pricing.subtotalMinor, pricing.currency)}
          </span>
        </div>

        <div className="flex items-baseline justify-between border-b border-white/15 py-3.5">
          <span className="flex items-center gap-2.5 text-sm font-medium text-white/70">
            Applied Discount
            <span className="rounded-full border border-mint-300/30 bg-mint-300/15 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-mint-300">
              {headlineDiscountPercent}%
            </span>
          </span>
          <span className="text-[17px] font-bold tabular-nums text-mint-300">
            − {formatMinor(pricing.effectiveDiscountMinor, pricing.currency)}
          </span>
        </div>

        {hasExemptItems ? (
          <p className="pt-3 text-[11px] leading-relaxed text-white/45">
            Headline discount would be {formatMinor(pricing.headlineDiscountMinor, pricing.currency)};
            implants and bone grafts are priced at cost and excluded.
          </p>
        ) : null}

        <div className="flex items-end justify-between gap-4 pt-5">
          <span className="flex flex-col gap-1">
            <span className="text-xs font-bold uppercase tracking-[.2em] text-white/50">Estimated Total</span>
            <span className="text-[11px] font-medium text-white/40">All discounts applied</span>
          </span>
          <span className="text-[40px] font-black leading-none tracking-[-.03em] tabular-nums text-gold-300">
            {formatMinor(pricing.totalMinor, pricing.currency)}
          </span>
        </div>
      </section>
    </div>
  );
}
