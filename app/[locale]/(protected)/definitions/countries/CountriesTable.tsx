"use client";

import { getData as getCountryData } from "country-list";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import {
  archiveCountrySetting,
  createCountrySetting,
  reorderCountrySetting,
  updateCountrySetting,
} from "@/app/actions/definitions";
import { createCountrySettingSchema, updateCountrySettingSchema } from "@/lib/validation/crm";
import type { CountrySetting } from "@prisma/client";

// Same ISO 3166-1 alpha-2 source `country-list` already provides elsewhere
// in this app (components/offer/PatientForm.tsx) — reused here
// independently rather than importing anything from that guarded file.
const COUNTRY_CODE_OPTIONS = getCountryData()
  .map((country) => ({ value: country.code, label: `${country.name} (${country.code})` }))
  .sort((a, b) => a.label.localeCompare(b.label));

const CURRENCY_OPTIONS = [
  { value: "GBP", label: "GBP" },
  { value: "USD", label: "USD" },
  { value: "EUR", label: "EUR" },
];

const PDF_LOCALE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "tr", label: "Turkish" },
  { value: "ar", label: "Arabic" },
];

const columns: DefinitionColumn<CountrySetting>[] = [
  { key: "code", label: "Country", type: "select", options: COUNTRY_CODE_OPTIONS },
  { key: "defaultCurrency", label: "Default currency", type: "select", options: CURRENCY_OPTIONS },
  { key: "defaultPdfLocale", label: "Default PDF language", type: "select", options: PDF_LOCALE_OPTIONS },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function CountriesTable({ data }: { data: CountrySetting[] }) {
  return (
    <DefinitionTable
      title="country setting"
      data={data}
      columns={columns}
      createSchema={createCountrySettingSchema}
      updateSchema={updateCountrySettingSchema}
      actions={{
        create: createCountrySetting,
        update: updateCountrySetting,
        archive: archiveCountrySetting,
        reorder: reorderCountrySetting,
      }}
      getLabel={(row) => row.code}
      similarityField="code"
    />
  );
}
