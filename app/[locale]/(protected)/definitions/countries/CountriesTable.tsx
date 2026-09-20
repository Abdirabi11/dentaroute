"use client";

import { getData as getCountryData } from "country-list";
import { useTranslations } from "next-intl";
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
// Country names themselves aren't run through `t(...)` — `country-list`
// has no Turkish name data, and localizing the world's country names is a
// larger scope than this module's own i18n pass. Currency codes (GBP/USD/
// EUR) are left as-is for the same reason `en.json`'s own `Pdf.bankTransfer.
// currency` value is a plain code, not translated text.
const COUNTRY_CODE_OPTIONS = getCountryData()
  .map((country) => ({ value: country.code, label: `${country.name} (${country.code})` }))
  .sort((a, b) => a.label.localeCompare(b.label));

const CURRENCY_OPTIONS = [
  { value: "GBP", label: "GBP" },
  { value: "USD", label: "USD" },
  { value: "EUR", label: "EUR" },
];

/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function CountriesTable({ data }: { data: CountrySetting[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<CountrySetting>[] = [
    { key: "code", label: t("columns.country"), type: "select", options: COUNTRY_CODE_OPTIONS },
    { key: "defaultCurrency", label: t("columns.defaultCurrency"), type: "select", options: CURRENCY_OPTIONS },
    {
      key: "defaultPdfLocale",
      label: t("columns.defaultPdfLanguage"),
      type: "select",
      options: [
        { value: "en", label: t("options.pdfLanguage.english") },
        { value: "tr", label: t("options.pdfLanguage.turkish") },
        { value: "ar", label: t("options.pdfLanguage.arabic") },
      ],
    },
  ];

  return (
    <DefinitionTable
      title={t("titles.countrySetting")}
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
