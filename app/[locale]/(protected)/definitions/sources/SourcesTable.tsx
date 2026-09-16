"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveSource, createSource, reorderSource, updateSource } from "@/app/actions/definitions";
import { createSourceSchema, updateSourceSchema } from "@/lib/validation/crm";
import type { Source } from "@prisma/client";

const SOURCE_KIND_OPTIONS = [
  { value: "WEBSITE", label: "Website" },
  { value: "CAMPAIGN", label: "Campaign" },
  { value: "CHANNEL", label: "Channel" },
  { value: "REFERRAL", label: "Referral" },
  { value: "MANUAL", label: "Manual" },
];

type SourceRow = Source & { usageCount: number };

const columns: DefinitionColumn<SourceRow>[] = [
  { key: "name", label: "Name" },
  { key: "kind", label: "Kind", type: "select", options: SOURCE_KIND_OPTIONS },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function SourcesTable({ data }: { data: SourceRow[] }) {
  return (
    <DefinitionTable
      title="source"
      data={data}
      columns={columns}
      createSchema={createSourceSchema}
      updateSchema={updateSourceSchema}
      actions={{ create: createSource, update: updateSource, archive: archiveSource, reorder: reorderSource }}
      getLabel={(row) => row.name}
      similarityField="name"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
