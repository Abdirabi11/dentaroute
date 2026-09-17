"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveTag, createTag, reorderTag, updateTag } from "@/app/actions/definitions";
import { createTagSchema, updateTagSchema } from "@/lib/validation/crm";
import type { Tag } from "@prisma/client";

type TagRow = Tag & { usageCount: number };

const columns: DefinitionColumn<TagRow>[] = [
  { key: "label", label: "Label" },
  { key: "color", label: "Color", type: "color" },
];

/**
 * Same Server->Client boundary reasoning as StagesTable.tsx's own note —
 * `page.tsx` fetches `data` server-side, this already-client wrapper owns
 * everything DefinitionTable's config needs beyond the raw rows (the Zod
 * schemas, the Server Action references).
 */
export function TagsTable({ data }: { data: TagRow[] }) {
  return (
    <DefinitionTable
      title="tag"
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
