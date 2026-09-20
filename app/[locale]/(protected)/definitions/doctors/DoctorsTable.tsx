"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveDoctor, createDoctor, reorderDoctor, updateDoctor } from "@/app/actions/definitions";
import { createDoctorSchema, updateDoctorSchema } from "@/lib/validation/crm";
import type { Doctor } from "@prisma/client";

type DoctorRow = Doctor & { usageCount: number };

/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function DoctorsTable({ data }: { data: DoctorRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<DoctorRow>[] = [
    { key: "fullName", label: t("columns.fullName") },
    { key: "title", label: t("columns.title"), placeholder: t("placeholders.doctorTitle") },
    { key: "specialty", label: t("columns.specialty") },
  ];

  return (
    <DefinitionTable
      title={t("titles.doctor")}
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
