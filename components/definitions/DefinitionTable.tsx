"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  useForm,
  Controller,
  type Control,
  type DefaultValues,
  type FieldValues,
  type Path,
  type Resolver,
  type UseFormRegister,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ZodType } from "zod";

/**
 * `createSchema`/`updateSchema` arrive as the generic `ZodType<T>` — that
 * erases the concrete schema shape `zodResolver`'s overloads pattern-match
 * against (they want a schema whose own input type is already known to be
 * `FieldValues`-shaped), so TS can't verify a resolver built from a generic
 * prop lines up with `T` purely on its own. The `as never` below is a
 * deliberate, narrow escape hatch for exactly that generic-prop limitation
 * — not a way to skip validation, which still genuinely runs. The real
 * guarantee: every actual call site sets `T = z.infer<typeof theRealSchema>`
 * (Task 5's per-definition configs), so this always resolves into exactly
 * the shape the form already expects.
 */
function genericZodResolver<T extends FieldValues>(schema: ZodType<T>): Resolver<T> {
  return zodResolver(schema as never) as unknown as Resolver<T>;
}
import type { SafeActionResult } from "@/lib/safe-action";
import { ColorPickerInput } from "@/components/definitions/ColorPickerInput";
import { findSimilarLabel } from "@/components/definitions/text-similarity";

const FIELD_INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";
const BUTTON_PRIMARY =
  "rounded-full bg-navy-800 px-4 py-2 text-[11px] font-bold uppercase tracking-[.12em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const BUTTON_GHOST =
  "rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-40";
const ICON_BUTTON =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-navy-800/20 text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-30";

/* -------------------------------------------------------------------------
 * Icons — hand-rolled inline SVGs matching components/admin/UsersTable.tsx's
 * own `TrashIcon` convention (24x24 viewBox, currentColor stroke), not a
 * shared icon library or emoji glyphs.
 * ---------------------------------------------------------------------- */

function ArrowUpIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5" />
      <path d="M5 12l7-7 7 7" />
    </svg>
  );
}

function ArrowDownIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14" />
      <path d="M19 12l-7 7-7-7" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3Z" />
    </svg>
  );
}

function ArchiveIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="5" rx="1" />
      <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
      <path d="M10 13h4" />
    </svg>
  );
}

/* -------------------------------------------------------------------------
 * Config types
 * ---------------------------------------------------------------------- */

export interface DefinitionRow {
  id: string;
  sortOrder: number;
  isActive: boolean;
}

export type DefinitionFieldType = "text" | "number" | "color" | "select" | "boolean";

export interface DefinitionSelectOption {
  value: string;
  label: string;
}

/**
 * `key` is checked against the row type `T` only — a generic component
 * can't cleanly express "this key also exists, compatibly, on two other
 * unrelated generic schema types" without the constraint becoming
 * unreadable. The rest of the contract: every column's `key` must name a
 * real field on both `createSchema` and `updateSchema` too. A per-type
 * config (Task 5) getting that wrong fails fast and visibly — the field
 * stays empty, or Zod rejects the submit — never silently.
 */
export interface DefinitionColumn<T> {
  key: keyof T & string;
  label: string;
  type?: DefinitionFieldType;
  options?: readonly DefinitionSelectOption[];
  placeholder?: string;
  /** Shown as a table column but never rendered as an input in the
   * create/edit form — e.g. a value computed server-side. */
  readOnly?: boolean;
}

export interface DefinitionTableActions<TCreate extends FieldValues, TUpdate extends FieldValues> {
  create: (input: TCreate) => Promise<SafeActionResult<{ id: string }>>;
  update: (input: TUpdate) => Promise<SafeActionResult<{ id: string }>>;
  archive: (input: { id: string }) => Promise<SafeActionResult<{ id: string }>>;
  reorder: (input: { id: string; direction: "up" | "down" }) => Promise<SafeActionResult<{ id: string }>>;
}

export interface DefinitionTableProps<
  T extends DefinitionRow,
  TCreate extends FieldValues,
  TUpdate extends FieldValues & { id: string },
> {
  /** Plural noun used in the row-count line, e.g. "stage". */
  title: string;
  data: T[];
  columns: DefinitionColumn<T>[];
  createSchema: ZodType<TCreate>;
  updateSchema: ZodType<TUpdate>;
  actions: DefinitionTableActions<TCreate, TUpdate>;
  /** Text compared for the "already exists" warning and shown as a row's
   * fallback label — a function rather than a fixed field name, since not
   * every definition has one canonical "name" column (`Service` has
   * `nameEn`/`nameTr`/`nameAr`/…, no plain `name`). */
  getLabel: (row: T) => string;
  /** Which create-form field the similarity warning watches — almost
   * always the same field `getLabel` reads back off a saved row. */
  similarityField: keyof TCreate & string;
  /** Rows depending on this definition (leads, plans, …). When provided,
   * renders a "Used by" column and disables Archive once count > 0, with
   * an explanatory title. This is a UX guard only — the real block is
   * server-side (lib/services/definitions.ts's own archive functions
   * already refuse unconditionally), so a stale or omitted count here can
   * never actually let an in-use definition get archived. */
  getUsageCount?: (row: T) => number;
}

/* -------------------------------------------------------------------------
 * Layout helpers
 * ---------------------------------------------------------------------- */

function buildGridTemplate(columnCount: number, hasUsageColumn: boolean): string {
  const dataColumns = Array.from({ length: columnCount }, (_, i) => (i === 0 ? "1.6fr" : "1fr"));
  const usageColumn = hasUsageColumn ? ["110px"] : [];
  return [...dataColumns, ...usageColumn, "184px"].join(" ");
}

/** `t` arrives as a plain callback from the caller's own `useTranslations`
 * call — this stays an ordinary function (not a component), so it can't
 * call the hook itself, but calling an already-resolved `t` from inside
 * one is fine anywhere. */
function renderCellValue<T>(
  value: unknown,
  column: DefinitionColumn<T>,
  t: ReturnType<typeof useTranslations>,
): React.ReactNode {
  if (column.type === "color" && typeof value === "string" && value) {
    return (
      <span className="inline-flex items-center gap-2">
        <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-200" style={{ backgroundColor: value }} />
        {value}
      </span>
    );
  }
  if (column.type === "boolean") return value ? t("table.booleanYes") : t("table.booleanNo");
  if (column.type === "select" && column.options) {
    return column.options.find((option) => option.value === value)?.label ?? String(value ?? "—");
  }
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

/* -------------------------------------------------------------------------
 * Shared field input — one component, generic over whichever form's
 * `TValues` it's rendered inside (the create row's `TCreate`, or the edit
 * row's `TUpdate`).
 * ---------------------------------------------------------------------- */

function DefinitionFieldInput<TValues extends FieldValues>({
  name,
  type,
  options,
  placeholder,
  register,
  control,
  disabled,
}: {
  name: Path<TValues>;
  type: DefinitionFieldType;
  options?: readonly DefinitionSelectOption[];
  placeholder?: string;
  register: UseFormRegister<TValues>;
  control: Control<TValues>;
  disabled?: boolean;
}) {
  if (type === "color") {
    return (
      <Controller
        name={name}
        control={control}
        render={({ field }) => (
          <ColorPickerInput value={(field.value as string) ?? ""} onChange={field.onChange} disabled={disabled} />
        )}
      />
    );
  }

  if (type === "select") {
    return (
      <select {...register(name)} disabled={disabled} className={FIELD_INPUT}>
        {(options ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  if (type === "boolean") {
    return (
      <input
        type="checkbox"
        {...register(name)}
        disabled={disabled}
        className="h-4 w-4 rounded border-slate-300 text-navy-800 focus:ring-gold-400/40"
      />
    );
  }

  if (type === "number") {
    return (
      <input
        type="number"
        {...register(name, { valueAsNumber: true })}
        disabled={disabled}
        placeholder={placeholder}
        className={FIELD_INPUT}
      />
    );
  }

  return <input type="text" {...register(name)} disabled={disabled} placeholder={placeholder} className={FIELD_INPUT} />;
}

/* -------------------------------------------------------------------------
 * Create row — always mounted, at the top of the table.
 * ---------------------------------------------------------------------- */

function DefinitionCreateRow<T extends DefinitionRow, TCreate extends FieldValues>({
  columns,
  createSchema,
  onCreate,
  similarityField,
  existingLabels,
  gridTemplate,
  hasUsageColumn,
}: {
  columns: DefinitionColumn<T>[];
  createSchema: ZodType<TCreate>;
  onCreate: (input: TCreate) => Promise<SafeActionResult<{ id: string }>>;
  similarityField: keyof TCreate & string;
  existingLabels: string[];
  gridTemplate: string;
  hasUsageColumn: boolean;
}) {
  const t = useTranslations("Definitions");
  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<TCreate>({ resolver: genericZodResolver(createSchema) });
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const watchedValue = watch(similarityField as Path<TCreate>) as unknown;
  const similarMatch =
    typeof watchedValue === "string" && watchedValue.trim() ? findSimilarLabel(watchedValue, existingLabels) : null;

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await onCreate(values);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      reset();
    });
  });

  return (
    <li className="border-b-2 border-dashed border-gold-400/50 bg-[#FBF8F0] px-6 py-4 sm:px-8">
      <form onSubmit={onSubmit} className="grid items-start gap-3" style={{ gridTemplateColumns: gridTemplate }}>
        {columns.map((column) => {
          const fieldMessage = errors[column.key as keyof TCreate]?.message as string | undefined;
          return (
            <div key={column.key}>
              {!column.readOnly ? (
                <>
                  <DefinitionFieldInput<TCreate>
                    name={column.key as Path<TCreate>}
                    type={column.type ?? "text"}
                    options={column.options}
                    placeholder={column.placeholder ?? column.label}
                    register={register}
                    control={control}
                    disabled={isPending}
                  />
                  {fieldMessage ? <p className={FIELD_ERROR}>{fieldMessage}</p> : null}
                  {column.key === similarityField && similarMatch ? (
                    <p className="mt-1 text-xs font-medium text-amber-600">{t("table.confirmSimilar", { value: similarMatch })}</p>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
        {hasUsageColumn ? <div /> : null}
        <div className="flex items-center justify-end">
          <button type="submit" disabled={isPending} className={BUTTON_PRIMARY}>
            {isPending ? t("table.addingButton") : t("table.addButton")}
          </button>
        </div>
        {serverError ? <p className="col-span-full text-xs font-medium text-red-600">{serverError}</p> : null}
      </form>
    </li>
  );
}

/* -------------------------------------------------------------------------
 * Edit row — swapped in over a row's normal display when it's being edited.
 * ---------------------------------------------------------------------- */

function DefinitionEditRow<T extends DefinitionRow, TUpdate extends FieldValues & { id: string }>({
  row,
  columns,
  updateSchema,
  onUpdate,
  onCancel,
  gridTemplate,
  hasUsageColumn,
}: {
  row: T;
  columns: DefinitionColumn<T>[];
  updateSchema: ZodType<TUpdate>;
  onUpdate: (input: TUpdate) => Promise<SafeActionResult<{ id: string }>>;
  onCancel: () => void;
  gridTemplate: string;
  hasUsageColumn: boolean;
}) {
  // Built from `columns` + the row's own current values, not a caller-
  // supplied mapper — keeps the public config surface small. Same
  // runtime-contract tradeoff as `DefinitionColumn.key` above: the cast is
  // safe as long as every column key really is a field `updateSchema`
  // accepts, which is the same contract every field input already relies on.
  const defaultValues = {
    id: row.id,
    ...Object.fromEntries(columns.filter((column) => !column.readOnly).map((column) => [column.key, row[column.key]])),
  } as unknown as TUpdate;

  const t = useTranslations("Definitions");
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<TUpdate>({
    resolver: genericZodResolver(updateSchema),
    defaultValues: defaultValues as DefaultValues<TUpdate>,
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await onUpdate(values);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      onCancel();
    });
  });

  return (
    <li className="border-b border-gold-400/50 bg-[#FBF8F0] px-6 py-4 sm:px-8">
      <form onSubmit={onSubmit} className="grid items-start gap-3" style={{ gridTemplateColumns: gridTemplate }}>
        {columns.map((column) => {
          const fieldMessage = errors[column.key as keyof TUpdate]?.message as string | undefined;
          return (
            <div key={column.key}>
              {!column.readOnly ? (
                <>
                  <DefinitionFieldInput<TUpdate>
                    name={column.key as Path<TUpdate>}
                    type={column.type ?? "text"}
                    options={column.options}
                    placeholder={column.placeholder ?? column.label}
                    register={register}
                    control={control}
                    disabled={isPending}
                  />
                  {fieldMessage ? <p className={FIELD_ERROR}>{fieldMessage}</p> : null}
                </>
              ) : null}
            </div>
          );
        })}
        {hasUsageColumn ? <div /> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="submit" disabled={isPending} className={BUTTON_PRIMARY}>
            {isPending ? t("table.savingButton") : t("table.saveButton")}
          </button>
          <button type="button" onClick={onCancel} disabled={isPending} className={BUTTON_GHOST}>
            {t("table.cancelButton")}
          </button>
        </div>
        {serverError ? <p className="col-span-full text-xs font-medium text-red-600">{serverError}</p> : null}
      </form>
    </li>
  );
}

/* -------------------------------------------------------------------------
 * DefinitionTable — the exported component.
 * ---------------------------------------------------------------------- */

export function DefinitionTable<
  T extends DefinitionRow,
  TCreate extends FieldValues,
  TUpdate extends FieldValues & { id: string },
>({ title, data, columns, createSchema, updateSchema, actions, getLabel, similarityField, getUsageCount }: DefinitionTableProps<
  T,
  TCreate,
  TUpdate
>) {
  const t = useTranslations("Definitions");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const hasUsageColumn = typeof getUsageCount === "function";
  const gridTemplate = buildGridTemplate(columns.length, hasUsageColumn);

  const handleArchive = (row: T) => {
    const usageCount = getUsageCount?.(row) ?? 0;
    if (usageCount > 0 || !row.isActive) return; // defense in depth — button is already disabled for these
    const confirmed = window.confirm(t("table.confirmArchive", { label: getLabel(row) }));
    if (!confirmed) return;

    setActionError(null);
    setArchivingId(row.id);
    void actions.archive({ id: row.id }).then((result) => {
      setArchivingId(null);
      if ("error" in result) setActionError(result.error);
    });
  };

  const handleReorder = (id: string, direction: "up" | "down") => {
    setActionError(null);
    setReorderingId(id);
    void actions.reorder({ id, direction }).then((result) => {
      setReorderingId(null);
      if ("error" in result) setActionError(result.error);
    });
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <span className="text-sm text-slate-500">{t("table.rowCount", { count: data.length, title })}</span>
      </div>

      {actionError ? <p className="mb-3 text-xs font-medium text-red-600">{actionError}</p> : null}

      <div className="overflow-hidden rounded-4xl bg-white shadow-card">
        <div className="grid gap-3 border-b-2 border-navy-800 px-6 py-4 sm:px-8" style={{ gridTemplateColumns: gridTemplate }}>
          {columns.map((column) => (
            <span key={column.key} className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">
              {column.label}
            </span>
          ))}
          {hasUsageColumn ? (
            <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnUsedBy")}</span>
          ) : null}
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnActions")}</span>
        </div>

        <ul>
          <DefinitionCreateRow
            columns={columns}
            createSchema={createSchema}
            onCreate={actions.create}
            similarityField={similarityField}
            existingLabels={data.map(getLabel)}
            gridTemplate={gridTemplate}
            hasUsageColumn={hasUsageColumn}
          />

          {data.length === 0 ? (
            <li className="px-6 py-8 text-center text-sm text-slate-400 sm:px-8">{t("table.emptyState")}</li>
          ) : (
            data.map((row, i) =>
              editingId === row.id ? (
                <DefinitionEditRow
                  key={row.id}
                  row={row}
                  columns={columns}
                  updateSchema={updateSchema}
                  onUpdate={actions.update}
                  onCancel={() => setEditingId(null)}
                  gridTemplate={gridTemplate}
                  hasUsageColumn={hasUsageColumn}
                />
              ) : (
                <li
                  key={row.id}
                  className={`grid items-center gap-3 px-6 py-3.5 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
                    i < data.length - 1 ? "border-b border-slate-100" : ""
                  } ${!row.isActive ? "opacity-50" : ""}`}
                  style={{ gridTemplateColumns: gridTemplate }}
                >
                  {columns.map((column) => (
                    <span key={column.key} className="truncate text-sm text-navy-800">
                      {renderCellValue(row[column.key], column, t)}
                    </span>
                  ))}
                  {hasUsageColumn ? (
                    <span className="text-sm tabular-nums text-slate-500">{getUsageCount?.(row) ?? 0}</span>
                  ) : null}
                  <span className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleReorder(row.id, "up")}
                      disabled={i === 0 || reorderingId === row.id}
                      aria-label={t("table.moveUp")}
                      title={t("table.moveUp")}
                      className={ICON_BUTTON}
                    >
                      <ArrowUpIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReorder(row.id, "down")}
                      disabled={i === data.length - 1 || reorderingId === row.id}
                      aria-label={t("table.moveDown")}
                      title={t("table.moveDown")}
                      className={ICON_BUTTON}
                    >
                      <ArrowDownIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(row.id)}
                      aria-label={t("table.editAction")}
                      title={t("table.editAction")}
                      className={ICON_BUTTON}
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchive(row)}
                      disabled={archivingId === row.id || !row.isActive || (getUsageCount ? getUsageCount(row) > 0 : false)}
                      aria-label={t("table.archiveAction")}
                      title={
                        !row.isActive
                          ? t("table.alreadyArchived")
                          : getUsageCount && getUsageCount(row) > 0
                            ? t("table.cannotArchive", { count: getUsageCount(row) })
                            : t("table.archiveAction")
                      }
                      className={`${ICON_BUTTON} text-red-500 hover:border-red-300 hover:bg-red-50`}
                    >
                      <ArchiveIcon />
                    </button>
                  </span>
                </li>
              ),
            )
          )}
        </ul>
      </div>
    </div>
  );
}
