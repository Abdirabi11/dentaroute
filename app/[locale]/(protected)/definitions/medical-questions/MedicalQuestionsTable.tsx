"use client";

import { useTranslations } from "next-intl";
import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import {
  archiveMedicalQuestion,
  createMedicalQuestion,
  reorderMedicalQuestion,
  updateMedicalQuestion,
} from "@/app/actions/definitions";
import { createMedicalQuestionSchema, updateMedicalQuestionSchema } from "@/lib/validation/crm";
import type { MedicalQuestion } from "@prisma/client";

type MedicalQuestionRow = MedicalQuestion & { usageCount: number };

// Only the English text and the two structural fields are exposed as table
// columns — textTr/textAr/textDe/textFr exist on the model but a flat
// table column per language reads poorly; a dedicated multilingual editor
// is a better fit for those and is out of scope for "assemble these pages".
/** See stages/StagesTable.tsx's own note on why this split exists, and why
 * `columns` lives inside the component body. */
export function MedicalQuestionsTable({ data }: { data: MedicalQuestionRow[] }) {
  const t = useTranslations("Definitions");

  const columns: DefinitionColumn<MedicalQuestionRow>[] = [
    { key: "textEn", label: t("columns.questionEnglish") },
    {
      key: "answerType",
      label: t("columns.answerType"),
      type: "select",
      options: [
        { value: "YES_NO", label: t("options.answerType.yesNo") },
        { value: "YES_NO_DETAIL", label: t("options.answerType.yesNoDetail") },
        { value: "TEXT", label: t("options.answerType.freeText") },
        { value: "NUMBER", label: t("options.answerType.number") },
        { value: "DATE", label: t("options.answerType.date") },
      ],
    },
    { key: "isCritical", label: t("columns.critical"), type: "boolean" },
  ];

  return (
    <DefinitionTable
      title={t("titles.medicalQuestion")}
      data={data}
      columns={columns}
      createSchema={createMedicalQuestionSchema}
      updateSchema={updateMedicalQuestionSchema}
      actions={{
        create: createMedicalQuestion,
        update: updateMedicalQuestion,
        archive: archiveMedicalQuestion,
        reorder: reorderMedicalQuestion,
      }}
      getLabel={(row) => row.textEn}
      similarityField="textEn"
      getUsageCount={(row) => row.usageCount}
    />
  );
}
