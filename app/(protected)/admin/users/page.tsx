import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUsers } from "@/app/actions/users";
import { UsersTable } from "@/components/admin/UsersTable";

// Always the current team roster — never statically prerendered.
export const dynamic = "force-dynamic";

/**
 * Defense in depth: `proxy.ts` already keeps non-admins off `/admin/:path*`,
 * and `getUsers()` (app/actions/users.ts) independently throws unless the
 * *current* session is ADMIN. This redirect is a third, page-level check —
 * cheap, and means a gap in either of the other two layers still can't
 * expose this page to anyone but an admin.
 */
export default async function AdminUsersPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const users = await getUsers();

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinic Administration</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Team &amp; Users</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">
          Manage who can sign in to this clinic&apos;s workspace, their role, and their password.
        </p>
      </div>

      <UsersTable users={users} currentUserId={session.user.id} />
    </main>
  );
}
