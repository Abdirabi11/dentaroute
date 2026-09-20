"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveService, createService, reorderService, updateService } from "@/app/actions/definitions";
import { createServiceSchema, updateServiceSchema } from "@/lib/validation/crm";
import type { Service } from "@prisma/client";

type ServiceRow = Service & { usageCount: number };

// Only `nameEn` is exposed here — nameTr/nameAr/nameDe/nameFr exist on the
// model but a flat table column per language reads poorly; same trim as
// medical-questions, for the same reason.
/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function ServicesTable({ data }: { data: ServiceRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<ServiceRow>[] = [{ key: "nameEn", label: t("columns.nameEnglish") }];

  return (
    <DefinitionTable
      title={t("titles.service")}
      data={data}
      columns={columns}
      createSchema={createServiceSchema}
      updateSchema={updateServiceSchema}
      actions={{ create: createService, update: updateService, archive: archiveService, reorder: reorderService }}
      getLabel={(row) => row.nameEn}
      similarityField="nameEn"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
