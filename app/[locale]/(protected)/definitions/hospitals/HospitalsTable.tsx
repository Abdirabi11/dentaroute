"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveHospital, createHospital, reorderHospital, updateHospital } from "@/app/actions/definitions";
import { createHospitalSchema, updateHospitalSchema } from "@/lib/validation/crm";
import type { Hospital } from "@prisma/client";

type HospitalRow = Hospital & { usageCount: number };

/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function HospitalsTable({ data }: { data: HospitalRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<HospitalRow>[] = [
    { key: "name", label: t("columns.name") },
    { key: "city", label: t("columns.city") },
    { key: "address", label: t("columns.address") },
  ];

  return (
    <DefinitionTable
      title={t("titles.hospital")}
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
