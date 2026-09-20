"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveStage, createStage, reorderStage, updateStage } from "@/app/actions/definitions";
import { createStageSchema, updateStageSchema } from "@/lib/validation/crm";
import type { Stage } from "@prisma/client";

type StageRow = Stage & { usageCount: number };

/**
 * A Zod schema instance and plain closures (`getLabel`, `getUsageCount`)
 * can't cross the Server -> Client Component boundary as props — only
 * plain serializable data and `"use server"` actions can. So this wrapper
 * (not `page.tsx` itself) owns everything DefinitionTable's config needs
 * beyond the raw row data; `page.tsx` fetches `data` server-side and hands
 * it to this already-client component, same as `actions.create` etc. being
 * imported directly here rather than threaded through as a prop — matching
 * components/admin/UsersTable.tsx's own direct-import convention for
 * Server Actions.
 *
 * `columns` moved inside the component body (was a module-level constant)
 * once its labels needed `t(...)` — `useTranslations` is a hook and can
 * only be called from inside a component/hook.
 */
export function StagesTable({ data }: { data: StageRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<StageRow>[] = [
    { key: "name", label: t("columns.name") },
    {
      key: "kind",
      label: t("columns.kind"),
      type: "select",
      options: [
        { value: "NEW", label: t("options.stageKind.new") },
        { value: "ACTIVE", label: t("options.stageKind.active") },
        { value: "WON", label: t("options.stageKind.won") },
        { value: "LOST", label: t("options.stageKind.lost") },
        { value: "DISCARDED", label: t("options.stageKind.discarded") },
      ],
    },
    { key: "color", label: t("columns.color"), type: "color" },
    { key: "staleAfterDays", label: t("columns.staleAfterDays"), type: "number", placeholder: t("placeholders.staleAfterDays") },
  ];

  return (
    <DefinitionTable
      title={t("titles.stage")}
      data={data}
      columns={columns}
      createSchema={createStageSchema}
      updateSchema={updateStageSchema}
      actions={{ create: createStage, update: updateStage, archive: archiveStage, reorder: reorderStage }}
      getLabel={(row) => row.name}
      similarityField="name"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
