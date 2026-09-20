import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { listOperations } from "@/app/actions/operations";
import { OperationsListTable } from "@/components/operations/OperationsListTable";
import { OperationsTabs } from "@/components/operations/OperationsTabs";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface OperationsPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Global Operations list — per the Phase 2 executive decision, visible to
 * every clinic agent with no ownership scoping at all (contrast `/leads`/
 * `/tasks`, both of which restrict to "mine" by default). There's
 * accordingly no "mine vs all" tab here, unlike those two pages.
 */
export default async function OperationsPage({ searchParams }: OperationsPageProps) {
  const resolvedSearchParams = await searchParams;
  const [, t] = await Promise.all([requireSessionUser(), getTranslations("Operations")]);

  const { rows, total } = await listOperations(resolvedSearchParams);
  const page = Number(resolvedSearchParams.page) || 1;
  const perPage = Number(resolvedSearchParams.perPage) || 20;

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("description")}</p>
      </div>

      <OperationsTabs active="manage" />

      <OperationsListTable rows={rows} total={total} page={page} perPage={perPage} />
    </main>
  );
}
