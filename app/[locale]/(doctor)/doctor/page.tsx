import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/session";
import { getDoctorQueue } from "@/app/actions/doctor";
import { DoctorReviewStack } from "@/components/doctor/DoctorReviewStack";

export const dynamic = "force-dynamic";

/**
 * `/doctor` — the "Ready for Doctor" review stack: every lead an agent sent
 * with "Send to Doctor" and the doctor hasn't answered yet, oldest first.
 * Doctors (`User.isDoctor`) and clinic admins only; anyone else is sent
 * back to the dashboard rather than shown an error.
 */
export default async function DoctorReviewPage() {
  const user = await requireSessionUser();
  if (!user.isDoctor && user.role !== "ADMIN") redirect("/dashboard");

  const cards = await getDoctorQueue();
  return <DoctorReviewStack cards={cards} />;
}
