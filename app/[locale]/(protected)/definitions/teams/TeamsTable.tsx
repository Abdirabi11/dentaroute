"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveTeam, createTeam, reorderTeam, updateTeam } from "@/app/actions/definitions";
import { createTeamSchema, updateTeamSchema } from "@/lib/validation/crm";
import type { Team } from "@prisma/client";

type TeamRow = Team & { usageCount: number };

const columns: DefinitionColumn<TeamRow>[] = [
  { key: "name", label: "Name" },
  { key: "locale", label: "Locale", placeholder: "e.g. en, tr, de" },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function TeamsTable({ data }: { data: TeamRow[] }) {
  return (
    <DefinitionTable
      title="team"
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
