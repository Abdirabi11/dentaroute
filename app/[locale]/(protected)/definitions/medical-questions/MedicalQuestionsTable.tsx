"use client";

import { DefinitionTable, type DefinitionColumn } from "@/components/definitions/DefinitionTable";
import {
  archiveMedicalQuestion,
  createMedicalQuestion,
  reorderMedicalQuestion,
  updateMedicalQuestion,
} from "@/app/actions/definitions";
import { createMedicalQuestionSchema, updateMedicalQuestionSchema } from "@/lib/validation/crm";
import type { MedicalQuestion } from "@prisma/client";

const ANSWER_TYPE_OPTIONS = [
  { value: "YES_NO", label: "Yes / No" },
  { value: "YES_NO_DETAIL", label: "Yes / No + detail" },
  { value: "TEXT", label: "Free text" },
  { value: "NUMBER", label: "Number" },
  { value: "DATE", label: "Date" },
];

type MedicalQuestionRow = MedicalQuestion & { usageCount: number };

// Only the English text and the two structural fields are exposed as table
// columns — textTr/textAr/textDe/textFr exist on the model but a flat
// table column per language reads poorly; a dedicated multilingual editor
// is a better fit for those and is out of scope for "assemble these pages".
const columns: DefinitionColumn<MedicalQuestionRow>[] = [
  { key: "textEn", label: "Question (English)" },
  { key: "answerType", label: "Answer type", type: "select", options: ANSWER_TYPE_OPTIONS },
  { key: "isCritical", label: "Critical?", type: "boolean" },
];

/** See stages/StagesTable.tsx's own note on why this split exists. */
export function MedicalQuestionsTable({ data }: { data: MedicalQuestionRow[] }) {
  return (
    <DefinitionTable
      title="medical question"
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
