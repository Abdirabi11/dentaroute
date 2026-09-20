"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveTag, createTag, reorderTag, updateTag } from "@/app/actions/definitions";
import { createTagSchema, updateTagSchema } from "@/lib/validation/crm";
import type { Tag } from "@prisma/client";

type TagRow = Tag & { usageCount: number };

/**
 * Same Server->Client boundary reasoning as StagesTable.tsx's own note —
 * `page.tsx` fetches `data` server-side, this already-client wrapper owns
 * everything DefinitionTable's config needs beyond the raw rows (the Zod
 * schemas, the Server Action references) — `columns` now lives inside the
 * component body too, since its labels need `t(...)`.
 */
export function TagsTable({ data }: { data: TagRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<TagRow>[] = [
    { key: "label", label: t("columns.label") },
    { key: "color", label: t("columns.color"), type: "color" },
  ];

  return (
    <DefinitionTable
      title={t("titles.tag")}
      data={data}
      columns={columns}
      createSchema={createTagSchema}
      updateSchema={updateTagSchema}
      actions={{ create: createTag, update: updateTag, archive: archiveTag, reorder: reorderTag }}
      getLabel={(row) => row.label}
      similarityField="label"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
