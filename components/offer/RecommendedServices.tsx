"use client";

import { useOfferStore } from "@/lib/store/offer-store";
import { formatMinor } from "@/lib/pricing";

/**
 * Reference-only panel for `recommendedCatalogItemIds` (lib/store/
 * offer-store.ts) — CatalogItems linked to whatever Services a converted
 * Lead had assigned, seeded once by `CreateOfferPageClient.tsx` when
 * `/create` is visited with a `?leadId=`. Renders nothing at all when the
 * list is empty (the common case: a brand-new offer with no lead behind
 * it, or the catalog hasn't finished loading yet — see the empty-render
 * check below), so this never appears as a confusing blank card.
 *
 * Deliberately not clickable-to-add: a `Procedure` always belongs to a
 * specific charted tooth (`PlanTooth.procedures`, lib/types.ts), and a
 * Lead's service has no tooth to attach one to — the agent still charts
 * the real teeth themselves in `RealisticChart`/`ToothEditor` below, this
 * just tells them what the patient already said they wanted while they do.
 */
export function RecommendedServices() {
  const recommendedCatalogItemIds = useOfferStore((s) => s.recommendedCatalogItemIds);
  const catalogItems = useOfferStore((s) => s.catalogItems);
  // Same convention `ToothEditor.tsx`'s own catalog dropdown already
  // follows — a catalog item's price is displayed in the *offer's* chosen
  // currency, not whatever `CatalogItem.currency` happens to be.
  const currency = useOfferStore((s) => s.currency);

  if (recommendedCatalogItemIds.length === 0) return null;

  const items = recommendedCatalogItemIds
    .map((id) => catalogItems.find((item) => item.id === id))
    .filter((item): item is (typeof catalogItems)[number] => Boolean(item));

  // The recommended ids are real (a Lead really had these services
  // assigned) even when none of them currently resolve against
  // `catalogItems` yet — either the catalog fetch (OfferBuilder.tsx's own
  // mount effect) hasn't landed, or the linked CatalogItem was archived
  // since. Nothing useful to show either way; the ids themselves aren't
  // worth rendering without a name/price to go with them.
  if (items.length === 0) return null;

  return (
    <section className="w-full max-w-[1080px] rounded-4xl border border-gold-400/30 bg-gold-50/60 p-6 shadow-card">
      <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Recommended From Lead</h2>
      <p className="m-0 mt-1 text-xs text-slate-500">
        This patient expressed interest in these services before converting — chart the matching teeth below to add them.
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="rounded-full border border-gold-400/50 bg-white px-3 py-1.5 text-xs font-semibold text-navy-800 shadow-sm"
          >
            {item.name}
            <span className="ml-1.5 text-slate-400">{formatMinor(item.priceMinor, currency)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
