"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import { archiveHotel, createHotel, reorderHotel, updateHotel } from "@/app/actions/definitions";
import { createHotelSchema, updateHotelSchema } from "@/lib/validation/crm";
import type { Hotel } from "@prisma/client";

const columns: DefinitionColumn<Hotel>[] = [
  { key: "name", label: "Name" },
  { key: "stars", label: "Stars", type: "number", placeholder: "1-5" },
  { key: "city", label: "City" },
  { key: "nightlyRate", label: "Nightly rate (minor units)", type: "number" },
  { key: "currency", label: "Currency", placeholder: "e.g. GBP" },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function HotelsTable({ data }: { data: Hotel[] }) {
  return (
    <DefinitionTable
      title="hotel"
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
