"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveHospital, createHospital, reorderHospital, updateHospital } from "@/app/actions/definitions";
import { createHospitalSchema, updateHospitalSchema } from "@/lib/validation/crm";
import type { Hospital } from "@prisma/client";

type HospitalRow = Hospital & { usageCount: number };

const columns: DefinitionColumn<HospitalRow>[] = [
  { key: "name", label: "Name" },
  { key: "city", label: "City" },
  { key: "address", label: "Address" },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function HospitalsTable({ data }: { data: HospitalRow[] }) {
  return (
    <DefinitionTable
      title="hospital"
      data={data}
      columns={columns}
      createSchema={createHospitalSchema}
      updateSchema={updateHospitalSchema}
      actions={{ create: createHospital, update: updateHospital, archive: archiveHospital, reorder: reorderHospital }}
      getLabel={(row) => row.name}
      similarityField="name"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
