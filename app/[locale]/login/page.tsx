import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { homePathFor } from "@/lib/home-path";
import { LoginForm } from "@/components/auth/LoginForm";

export default async function LoginPage() {
  const session = await getServerSession(authOptions);
  if (session) redirect(homePathFor(session.user.role));

  return (
    <main className="flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_60%_20%,#1B3B63,#071427)] px-4 py-16">
      <LoginForm />
    </main>
  );
}
