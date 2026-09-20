"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveSource, createSource, reorderSource, updateSource } from "@/app/actions/definitions";
import { createSourceSchema, updateSourceSchema } from "@/lib/validation/crm";
import type { Source } from "@prisma/client";

type SourceRow = Source & { usageCount: number };

/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function SourcesTable({ data }: { data: SourceRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<SourceRow>[] = [
    { key: "name", label: t("columns.name") },
    {
      key: "kind",
      label: t("columns.kind"),
      type: "select",
      options: [
        { value: "WEBSITE", label: t("options.sourceKind.website") },
        { value: "CAMPAIGN", label: t("options.sourceKind.campaign") },
        { value: "CHANNEL", label: t("options.sourceKind.channel") },
        { value: "REFERRAL", label: t("options.sourceKind.referral") },
        { value: "MANUAL", label: t("options.sourceKind.manual") },
      ],
    },
  ];

  return (
    <DefinitionTable
      title={t("titles.source")}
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
