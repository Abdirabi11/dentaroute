import { notFound } from "next/navigation";
import { getTreatmentPlanById } from "@/app/actions/treatments";
import { ResumeOfferLoader } from "@/components/offer/ResumeOfferLoader";

// Must never be statically prerendered — it fetches one specific plan by id
// at request time, and there's no fixed set of ids to prerender anyway.
export const dynamic = "force-dynamic";

export default async function ResumeTreatmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const plan = await getTreatmentPlanById(id);

  if (!plan) notFound();

  return <ResumeOfferLoader plan={plan} />;
}
