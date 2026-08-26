"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createCatalogItem } from "@/app/actions/catalog";
import { VISUAL_TYPE_OPTIONS, type VisualType } from "@/lib/catalog-visual-types";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

export default function CreateTreatmentPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [visualType, setVisualType] = useState<VisualType>("none");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const priceNumber = Number(price);
    if (!Number.isFinite(priceNumber) || priceNumber < 0) {
      setError("Enter a valid, non-negative price.");
      return;
    }

    startTransition(async () => {
      const result = await createCatalogItem({
        name,
        // Store price in minor units (pence), matching every other
        // monetary field in this app — see prisma/schema.prisma.
        priceMinor: Math.round(priceNumber * 100),
        visualType,
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.push("/treatments");
    });
  };

  return (
    <main className="mx-auto w-full max-w-[640px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Procedure Catalog</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Create Treatment</h1>
        <p className="m-0 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">
          Add a treatment to the catalog — its name, standard price, and whether it should ever alter the dental chart.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5 rounded-4xl bg-white p-8 shadow-card">
        <div>
          <label className={FIELD_LABEL} htmlFor="name">
            Name
          </label>
          <input
            id="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Zirconium Crown"
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label className={FIELD_LABEL} htmlFor="price">
            Price
          </label>
          <input
            id="price"
            type="number"
            required
            min={0}
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0.00"
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label className={FIELD_LABEL} htmlFor="visualType">
            Visual Effect
          </label>
          <select
            id="visualType"
            value={visualType}
            onChange={(e) => setVisualType(e.target.value as VisualType)}
            className={FIELD_INPUT}
          >
            {VISUAL_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="mt-1.5 block text-xs text-slate-400">
            &ldquo;Non-Visual&rdquo; treatments only ever appear in the billing/visit schedule.
          </span>
        </div>

        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

        <div className="mt-2 flex items-center gap-4">
          <button
            type="submit"
            disabled={isPending}
            className="rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
          >
            {isPending ? "Creating…" : "Create Treatment"}
          </button>
          <Link href="/treatments" className="text-xs font-semibold text-slate-400 transition hover:text-slate-600">
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}
