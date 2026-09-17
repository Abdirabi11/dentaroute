import { getPrehydrationData } from "@/app/actions/treatments";
import { CreateOfferPageClient } from "@/components/offer/CreateOfferPageClient";

interface CreateOfferPageProps {
  searchParams: Promise<{ patientId?: string; leadId?: string }>;
}

/**
 * Server Component wrapper — the only thing this page itself does is
 * resolve `?patientId=`/`?leadId=` into plain CRM prehydration data
 * (`getPrehydrationData`, app/actions/treatments.ts) before anything
 * renders, then hand that plain object to `CreateOfferPageClient`, a
 * `"use client"` component that owns the actual store-reset/hydrate effect
 * — same Server-fetches/Client-owns-behavior split this app settled on
 * after the RSC boundary crash discovered in the Merge Tool task (a Zod
 * schema or closure can't cross this boundary; a plain, already-resolved
 * data object can).
 */
export default async function CreateOfferPage({ searchParams }: CreateOfferPageProps) {
  const { patientId, leadId } = await searchParams;
  const prehydration = patientId || leadId ? await getPrehydrationData(patientId, leadId) : null;

  return <CreateOfferPageClient prehydration={prehydration} />;
}
