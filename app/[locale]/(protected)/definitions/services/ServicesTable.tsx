"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveService, createService, reorderService, updateService } from "@/app/actions/definitions";
import { createServiceSchema, updateServiceSchema } from "@/lib/validation/crm";
import type { Service } from "@prisma/client";

type ServiceRow = Service & { usageCount: number };

// Only `nameEn` is exposed here — nameTr/nameAr/nameDe/nameFr exist on the
// model but a flat table column per language reads poorly; same trim as
// medical-questions, for the same reason.
const columns: DefinitionColumn<ServiceRow>[] = [{ key: "nameEn", label: "Name (English)" }];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function ServicesTable({ data }: { data: ServiceRow[] }) {
  return (
    <DefinitionTable
      title="service"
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
