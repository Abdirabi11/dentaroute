"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveHotel, createHotel, reorderHotel, updateHotel } from "@/app/actions/definitions";
import { createHotelSchema, updateHotelSchema } from "@/lib/validation/crm";
import type { Hotel } from "@prisma/client";

/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function HotelsTable({ data }: { data: Hotel[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<Hotel>[] = [
    { key: "name", label: t("columns.name") },
    { key: "stars", label: t("columns.stars"), type: "number", placeholder: t("placeholders.stars") },
    { key: "city", label: t("columns.city") },
    { key: "nightlyRate", label: t("columns.nightlyRate"), type: "number" },
    { key: "currency", label: t("columns.currency"), placeholder: t("placeholders.currency") },
  ];

  return (
    <DefinitionTable
      title={t("titles.hotel")}
      data={data}
      columns={columns}
      createSchema={createHotelSchema}
      updateSchema={updateHotelSchema}
      actions={{ create: createHotel, update: updateHotel, archive: archiveHotel, reorder: reorderHotel }}
      getLabel={(row) => row.name}
      similarityField="name"
    />
  );
}
