"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveDoctor, createDoctor, reorderDoctor, updateDoctor } from "@/app/actions/definitions";
import { createDoctorSchema, updateDoctorSchema } from "@/lib/validation/crm";
import type { Doctor } from "@prisma/client";

type DoctorRow = Doctor & { usageCount: number };

const columns: DefinitionColumn<DoctorRow>[] = [
  { key: "fullName", label: "Full name" },
  { key: "title", label: "Title", placeholder: "e.g. DDS" },
  { key: "specialty", label: "Specialty" },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function DoctorsTable({ data }: { data: DoctorRow[] }) {
  return (
    <DefinitionTable
      title="doctor"
      data={data}
      columns={columns}
      createSchema={createDoctorSchema}
      updateSchema={updateDoctorSchema}
      actions={{ create: createDoctor, update: updateDoctor, archive: archiveDoctor, reorder: reorderDoctor }}
      getLabel={(row) => row.fullName}
      similarityField="fullName"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
