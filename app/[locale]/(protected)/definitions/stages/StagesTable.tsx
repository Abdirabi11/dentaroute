"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveStage, createStage, reorderStage, updateStage } from "@/app/actions/definitions";
import { createStageSchema, updateStageSchema } from "@/lib/validation/crm";
import type { Stage } from "@prisma/client";

const STAGE_KIND_OPTIONS = [
  { value: "NEW", label: "New" },
  { value: "ACTIVE", label: "Active" },
  { value: "WON", label: "Won" },
  { value: "LOST", label: "Lost" },
  { value: "DISCARDED", label: "Discarded" },
];

type StageRow = Stage & { usageCount: number };

const columns: DefinitionColumn<StageRow>[] = [
  { key: "name", label: "Name" },
  { key: "kind", label: "Kind", type: "select", options: STAGE_KIND_OPTIONS },
  { key: "color", label: "Color", type: "color" },
  { key: "staleAfterDays", label: "Stale after (days)", type: "number", placeholder: "e.g. 3" },
];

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
 */
export function StagesTable({ data }: { data: StageRow[] }) {
  return (
    <DefinitionTable
      title="stage"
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
