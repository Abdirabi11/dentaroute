"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveTeam, createTeam, reorderTeam, updateTeam } from "@/app/actions/definitions";
import { createTeamSchema, updateTeamSchema } from "@/lib/validation/crm";
import type { Team } from "@prisma/client";

type TeamRow = Team & { usageCount: number };

/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function TeamsTable({ data }: { data: TeamRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<TeamRow>[] = [
    { key: "name", label: t("columns.name") },
    { key: "locale", label: t("columns.locale"), placeholder: t("placeholders.locale") },
  ];

  return (
    <DefinitionTable
      title={t("titles.team")}
      data={data}
      columns={columns}
      createSchema={createTeamSchema}
      updateSchema={updateTeamSchema}
      actions={{ create: createTeam, update: updateTeam, archive: archiveTeam, reorder: reorderTeam }}
      getLabel={(row) => row.name}
      similarityField="name"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
