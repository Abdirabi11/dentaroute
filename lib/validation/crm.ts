import { z } from "zod";

/* -------------------------------------------------------------------------
 * Shared enum vocabularies. Kept as inline literal lists (not imported from
 * `@prisma/client`) — same convention every other file in lib/validation/
 * already follows, so this layer stays independent of the generated
 * Prisma client.
 * ---------------------------------------------------------------------- */

const GENDER_VALUES = ["MALE", "FEMALE", "OTHER", "UNDISCLOSED"] as const;
const STAGE_KIND_VALUES = ["NEW", "ACTIVE", "WON", "LOST", "DISCARDED"] as const;
const SOURCE_KIND_VALUES = ["WEBSITE", "CAMPAIGN", "CHANNEL", "REFERRAL", "MANUAL"] as const;
const TASK_TYPE_VALUES = ["CALL", "WHATSAPP", "EMAIL", "MEETING", "GENERIC"] as const;
const TASK_STATUS_VALUES = ["OPEN", "DONE", "CANCELLED"] as const;

/** Matches `settings-schema.ts`'s own `HEX_COLOR_PATTERN` — kept as a
 * separate constant here rather than imported, so this file doesn't take a
 * cross-domain dependency on the clinic-settings schema for one regex. */
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/* -------------------------------------------------------------------------
 * Lead
 * ---------------------------------------------------------------------- */

// A native `<select>` always submits a string, including for a "no
// selection" placeholder option (value=""); `.optional()` alone only
// tolerates a missing key, not an empty string, so every optional
// `<select>`-backed field needs "" treated as "not provided" before the
// rest of its schema runs — the same problem `email`'s own
// `.or(z.literal(""))` already solves for a plain `<input>`. Built with
// `.transform()`, not `z.preprocess()`: the latter's input type is always
// `unknown`, which breaks `zodResolver`'s generic inference (react-hook-
// form can no longer match its `Resolver<...>` type against this schema's
// own inferred type) — `.transform()` keeps a concrete `string | undefined`
// input type, so that inference still works. Centralized here rather than
// repeated per field.
const optionalSelectId = z
  .string()
  .optional()
  .transform((value) => (value ? value : undefined));

// Same empty-string problem as `optionalSelectId`, but for a plain
// `<input>`/free-text field: a cleared text box submits "" too, and
// `.trim().min(1).optional()` rejects that outright instead of treating it
// as "not provided" — the exact bug that made `LeadCreateForm.tsx`'s Full
// Name field (correctly left with no `required` attribute, since
// `Lead.fullName` is nullable) fail validation the moment someone left it
// blank. Also collapses whitespace-only input ("   ") to "not provided",
// rather than saving it as a literal string of spaces.
const optionalTrimmedText = () =>
  z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : undefined;
    });

const genderFormField = () =>
  z
    .string()
    .optional()
    .transform((value) => (value ? value : undefined))
    .pipe(z.enum(GENDER_VALUES).optional());

// For an `<input type="date">`-backed `@db.Date`/`DateTime?` field: same
// empty-string-means-absent handling, then coerced to a real `Date`. The
// coercion happens inside the same `.transform()` rather than a follow-up
// `.pipe(z.coerce.date())` — piping into a coercing schema hits the same
// concrete-input-type friction as `z.preprocess()` (its declared input is
// `unknown`), so `.refine()` validates the already-transformed `Date`
// instead.
const optionalFormDate = () =>
  z
    .string()
    .optional()
    .transform((value) => (value ? new Date(value) : undefined))
    .refine((date) => date === undefined || !Number.isNaN(date.getTime()), "Enter a valid date");

// Same shape as `optionalFormDate`, but for a *required* `<input
// type="datetime-local">` (Task.dueAt has no "not set" state — a follow-up
// always has a due date). The native input's value has no timezone
// component ("YYYY-MM-DDTHH:mm") — `new Date(value)` interprets it as the
// browser's own local wall-clock time, which is the right reading here:
// unlike a flight's airport-local time (Phase 2's Operations module),
// a follow-up task's due time is the *agent's own* local time, with no
// separate zone to track alongside it.
const requiredFormDateTime = () =>
  z
    .string()
    .min(1, "Due date is required")
    .transform((value) => new Date(value))
    .refine((date) => !Number.isNaN(date.getTime()), "Enter a valid date");

export const createLeadSchema = z.object({
  fullName: optionalTrimmedText(),
  // Raw, exactly as typed/pasted by staff. Normalized into `phoneE164`/
  // `phoneCountry`/`phoneInvalid` by `lib/phone.ts`'s `parsePhone`, inside
  // the Leads Service — not here: an unparsable number must still be
  // allowed to save (see `Lead.phoneInvalid` and the "needs cleanup" queue
  // in lib/services/leads.ts), so this schema only rejects an empty string,
  // never a malformed one.
  phone: z.string().trim().min(1, "Phone is required"),
  email: z.email("Enter a valid email").optional().or(z.literal("")),
  country: optionalTrimmedText(),
  gender: genderFormField(),
  teamId: optionalSelectId,
  assignedToId: optionalSelectId,
  sourceId: z.string().min(1, "Source is required"),
  stageId: z.string().min(1, "Stage is required"),
  serviceIds: z.array(z.string().min(1)).default([]),
});

/** The parsed/output shape — what `lib/services/leads.ts`'s `createLead`
 * actually receives once `createSafeAction`'s own `schema.safeParse` has
 * already run. Naming matches every other schema in this file
 * (`CreateStageInput`, etc.), all of which are output types too. */
export type CreateLeadInput = z.infer<typeof createLeadSchema>;

/** The raw, pre-transform shape a `<form>` actually produces (every native
 * `<select>` submits a plain string, including for gender/teamId/
 * assignedToId's "" placeholder option) — paired with `CreateLeadInput`
 * (the output) in `useForm`'s triple-generic form, same pattern
 * lib/validation/patient-schema.ts's `PatientFormInput`/`PatientFormValues`
 * already established for exactly this input-vs-output split. */
export type CreateLeadFormInput = z.input<typeof createLeadSchema>;

export const updateLeadStageSchema = z.object({
  id: z.string().min(1),
  stageId: z.string().min(1, "Stage is required"),
});

export type UpdateLeadStageInput = z.infer<typeof updateLeadStageSchema>;

/* -------------------------------------------------------------------------
 * Task 10 — Lead detail: inline-edit-bar mutations, notes, info edits,
 * and service toggles.
 * ---------------------------------------------------------------------- */

export const updateLeadSourceSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
});

export const assignLeadSchema = z.object({
  id: z.string().min(1),
  // Absent/"" both mean "unassign" — same `optionalSelectId` treatment as
  // `createLeadSchema`'s own `assignedToId`.
  assignedToId: optionalSelectId,
});

export const updateLeadTeamSchema = z.object({
  id: z.string().min(1),
  teamId: optionalSelectId,
});

export const addLeadNoteSchema = z.object({
  id: z.string().min(1),
  body: z.string().trim().min(1, "Note cannot be empty"),
});

export const updateLeadInfoSchema = z.object({
  id: z.string().min(1),
  fullName: optionalTrimmedText(),
  email: z.email("Enter a valid email").optional().or(z.literal("")),
  gender: genderFormField(),
  contactLang: optionalTrimmedText(),
  country: optionalTrimmedText(),
  operationDate: optionalFormDate(),
});

export type UpdateLeadInfoInput = z.infer<typeof updateLeadInfoSchema>;
/** Raw form-input shape (see `CreateLeadFormInput`'s own note on why this
 * split exists) — the Info tab's edit form is RHF-bound the same way
 * LeadCreateForm.tsx is. */
export type UpdateLeadInfoFormInput = z.input<typeof updateLeadInfoSchema>;

export const toggleLeadServiceSchema = z.object({
  id: z.string().min(1),
  serviceId: z.string().min(1),
});

export const toggleLeadTagSchema = z.object({
  id: z.string().min(1),
  tagId: z.string().min(1),
});

// Same empty-string-means-absent shape as `optionalFormDate` above, for a
// plain `<input type="number">` — deliberately not `z.coerce.number()`
// (used successfully elsewhere in this file, e.g. `createHotelSchema`, but
// only under `DefinitionTable.tsx`'s single-generic `useForm<TCreate>`
// binding). `ConvertManager.tsx`'s form follows `LeadCreateForm.tsx`'s
// triple-generic `useForm<Input, Context, Output>` split instead, which
// needs a concrete input type the same way `optionalSelectId` does — a
// coercing schema's input type is `unknown`, same inference break as
// `z.preprocess()`.
const optionalFormNumber = (min: number, max: number, message: string) =>
  z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? Number(trimmed) : undefined;
    })
    .refine((value) => value === undefined || (Number.isInteger(value) && value >= min && value <= max), message);

/* -------------------------------------------------------------------------
 * The Conversion Flow — Match, Link vs Create. `patientConversionInputSchema`
 * covers the fields a Lead can realistically supply toward a `Patient`
 * (Patient's own `dateOfBirth`/`phoneInvalid`/etc. are either not collected
 * on a Lead at all or computed server-side, same as `createLead`'s own
 * `phone` -> `phoneE164`/`phoneInvalid` split in lib/services/leads.ts).
 * ---------------------------------------------------------------------- */

export const patientConversionInputSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required"),
  lastName: z.string().trim().min(1, "Last name is required"),
  email: z.email("Enter a valid email").optional().or(z.literal("")),
  phone: optionalTrimmedText(),
  caseId: optionalTrimmedText(),
  age: optionalFormNumber(0, 120, "Enter a valid age (0-120)"),
  gender: genderFormField(),
  countryOfResidence: optionalTrimmedText(),
});

export type PatientConversionInput = z.infer<typeof patientConversionInputSchema>;
/** Raw form-input shape (see `CreateLeadFormInput`'s own note on why this
 * split exists) — `ConvertManager.tsx`'s "Create New Patient" form is
 * RHF-bound the same way `LeadCreateForm.tsx` is. */
export type PatientConversionFormInput = z.input<typeof patientConversionInputSchema>;

export const convertLeadSchema = z.discriminatedUnion("mode", [
  z.object({
    id: z.string().min(1),
    mode: z.literal("CREATE"),
    patientInput: patientConversionInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    mode: z.literal("LINK"),
    patientId: z.string().min(1),
    applyUpdates: patientConversionInputSchema.partial().optional(),
  }),
]);

export type ConvertLeadInput = z.infer<typeof convertLeadSchema>;

/* -------------------------------------------------------------------------
 * Definitions — Team / Stage / Source / Service. Every "create" schema
 * requires exactly what the model itself requires; every "update" schema
 * takes an `id` plus only the fields a definition edit can actually
 * change — never `clinicId` (a definition never moves clinics; enforced in
 * lib/services/definitions.ts, not here) and never `sortOrder` (assigned
 * by the service on create — see that file's own note).
 * ---------------------------------------------------------------------- */

export const createTeamSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  locale: z.string().trim().min(1, "Locale is required"),
});
export const updateTeamSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").optional(),
  locale: z.string().trim().min(1, "Locale is required").optional(),
});

export const createStageSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  kind: z.enum(STAGE_KIND_VALUES),
  color: z.string().trim().regex(HEX_COLOR_PATTERN, "Color must be a 6-digit hex value, e.g. #3B82F6"),
  staleAfterDays: z.number().int().positive().optional(),
});
export const updateStageSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").optional(),
  kind: z.enum(STAGE_KIND_VALUES).optional(),
  color: z.string().trim().regex(HEX_COLOR_PATTERN, "Color must be a 6-digit hex value, e.g. #3B82F6").optional(),
  staleAfterDays: z.number().int().positive().nullable().optional(),
});

export const createSourceSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  kind: z.enum(SOURCE_KIND_VALUES),
});
export const updateSourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").optional(),
  kind: z.enum(SOURCE_KIND_VALUES).optional(),
});

export const createServiceSchema = z.object({
  nameEn: z.string().trim().min(1, "English name is required"),
  nameTr: z.string().trim().optional(),
  nameAr: z.string().trim().optional(),
  nameDe: z.string().trim().optional(),
  nameFr: z.string().trim().optional(),
  catalogItemId: z.string().min(1).optional(),
});
export const updateServiceSchema = z.object({
  id: z.string().min(1),
  nameEn: z.string().trim().min(1, "English name is required").optional(),
  nameTr: z.string().trim().optional(),
  nameAr: z.string().trim().optional(),
  nameDe: z.string().trim().optional(),
  nameFr: z.string().trim().optional(),
  catalogItemId: z.string().min(1).nullable().optional(),
});

// Phase 2: Lead Tags. Same create/update split as every other Definition —
// `color` reuses `HEX_COLOR_PATTERN`, same as `createStageSchema`'s own.
export const createTagSchema = z.object({
  label: z.string().trim().min(1, "Label is required"),
  color: z.string().trim().regex(HEX_COLOR_PATTERN, "Color must be a 6-digit hex value, e.g. #3B82F6"),
});
export const updateTagSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1, "Label is required").optional(),
  color: z.string().trim().regex(HEX_COLOR_PATTERN, "Color must be a 6-digit hex value, e.g. #3B82F6").optional(),
});

/* -------------------------------------------------------------------------
 * Phase 2: Follow-up Tasks. `leadId`/`assignedToId` reuse `optionalSelectId`
 * — a task can exist with no Lead at all (see plan-phase2.md §2.1), and an
 * unassigned task is a normal state, same as `Lead.assignedToId`'s own
 * "Unassigned" option.
 * ---------------------------------------------------------------------- */

export const createTaskSchema = z.object({
  leadId: optionalSelectId,
  title: z.string().trim().min(1, "Title is required"),
  description: optionalTrimmedText(),
  type: z.enum(TASK_TYPE_VALUES),
  dueAt: requiredFormDateTime(),
  assignedToId: optionalSelectId,
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
/** Raw form-input shape (see `CreateLeadFormInput`'s own note on why this
 * split exists) — `LeadTasksTab.tsx`'s Quick Add form is RHF-bound the
 * same triple-generic way `LeadCreateForm.tsx` is. */
export type CreateTaskFormInput = z.input<typeof createTaskSchema>;

export const updateTaskStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(TASK_STATUS_VALUES),
});

export const archiveDefinitionSchema = z.object({
  id: z.string().min(1),
});

export const reorderDefinitionSchema = z.object({
  id: z.string().min(1),
  direction: z.enum(["up", "down"]),
});

/* -------------------------------------------------------------------------
 * Definitions — Doctor / Hospital / Hotel / CountrySetting / MedicalQuestion.
 * Same create/update split and rules as the block above.
 * ---------------------------------------------------------------------- */

const ANSWER_TYPE_VALUES = ["YES_NO", "YES_NO_DETAIL", "TEXT", "NUMBER", "DATE"] as const;

export const createDoctorSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required"),
  title: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
});
export const updateDoctorSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().trim().min(1, "Full name is required").optional(),
  title: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
});

export const createHospitalSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  city: z.string().trim().optional(),
  address: z.string().trim().optional(),
});
export const updateHospitalSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").optional(),
  city: z.string().trim().optional(),
  address: z.string().trim().optional(),
});

export const createHotelSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  stars: z.coerce.number().int().min(1, "1-5 stars").max(5, "1-5 stars").optional(),
  city: z.string().trim().optional(),
  // Minor units, same convention as every other price column in this app.
  nightlyRate: z.coerce.number().int().nonnegative("Must be zero or more").optional(),
  currency: z.string().trim().optional(),
});
export const updateHotelSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").optional(),
  stars: z.coerce.number().int().min(1, "1-5 stars").max(5, "1-5 stars").nullable().optional(),
  city: z.string().trim().optional(),
  nightlyRate: z.coerce.number().int().nonnegative("Must be zero or more").nullable().optional(),
  currency: z.string().trim().optional(),
});

export const createCountrySettingSchema = z.object({
  code: z
    .string()
    .trim()
    .length(2, "Country code must be 2 letters")
    .transform((value) => value.toUpperCase()),
  defaultCurrency: z.string().trim().optional(),
  defaultPdfLocale: z.string().trim().optional(),
});
export const updateCountrySettingSchema = z.object({
  id: z.string().min(1),
  code: z
    .string()
    .trim()
    .length(2, "Country code must be 2 letters")
    .transform((value) => value.toUpperCase())
    .optional(),
  defaultCurrency: z.string().trim().optional(),
  defaultPdfLocale: z.string().trim().optional(),
});

export const createMedicalQuestionSchema = z.object({
  textEn: z.string().trim().min(1, "English text is required"),
  textTr: z.string().trim().optional(),
  textAr: z.string().trim().optional(),
  textDe: z.string().trim().optional(),
  textFr: z.string().trim().optional(),
  answerType: z.enum(ANSWER_TYPE_VALUES),
  isCritical: z.boolean().optional(),
});
export const updateMedicalQuestionSchema = z.object({
  id: z.string().min(1),
  textEn: z.string().trim().min(1, "English text is required").optional(),
  textTr: z.string().trim().optional(),
  textAr: z.string().trim().optional(),
  textDe: z.string().trim().optional(),
  textFr: z.string().trim().optional(),
  answerType: z.enum(ANSWER_TYPE_VALUES).optional(),
  isCritical: z.boolean().optional(),
});

/* -------------------------------------------------------------------------
 * Task 6 — Bank Accounts & API Keys. Both ADMIN-only, per lib/session.ts's
 * `requireAdminUser`; enforced in app/actions/apikeys.ts and
 * app/actions/bank-accounts.ts, not here.
 * ---------------------------------------------------------------------- */

// General IBAN shape (ISO 13616): 2-letter country code, 2 check digits,
// then up to 30 alphanumeric characters — not a full mod-97 checksum
// validator (a real one is a meaningfully bigger piece of work than this
// task's "bespoke form" scope), but enough to catch obviously-wrong input
// before it reaches Postgres. Spaces are stripped and the value upper-cased
// first, since IBANs are commonly copy-pasted with spaces from bank
// portals ("TR33 0006 1005 1978 6457 8413 26").
const IBAN_PATTERN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;
const normalizeIban = (value: string) => value.replace(/\s+/g, "").toUpperCase();

export const createBankAccountSchema = z.object({
  label: z.string().trim().min(1, "Label is required"),
  bankName: z.string().trim().min(1, "Bank name is required"),
  accountHolder: z.string().trim().min(1, "Account holder is required"),
  iban: z
    .string()
    .trim()
    .transform(normalizeIban)
    .pipe(z.string().regex(IBAN_PATTERN, "Enter a valid IBAN")),
  swift: z.string().trim().optional(),
  currency: z.string().trim().min(1, "Currency is required"),
});
export const updateBankAccountSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1, "Label is required").optional(),
  bankName: z.string().trim().min(1, "Bank name is required").optional(),
  accountHolder: z.string().trim().min(1, "Account holder is required").optional(),
  iban: z
    .string()
    .trim()
    .transform(normalizeIban)
    .pipe(z.string().regex(IBAN_PATTERN, "Enter a valid IBAN"))
    .optional(),
  swift: z.string().trim().optional(),
  currency: z.string().trim().min(1, "Currency is required").optional(),
});

export const createApiKeySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});
export const revokeApiKeySchema = z.object({
  id: z.string().min(1),
});

/* -------------------------------------------------------------------------
 * Task 7 — the merge tool. Kept here (not in lib/services/merge.ts) so
 * lib/services keeps depending on lib/validation, not the reverse — the
 * same direction every other service in this app already follows.
 * ---------------------------------------------------------------------- */

export const MERGEABLE_ENTITY_TYPES = [
  "Stage",
  "Source",
  "Team",
  "CountrySetting",
  "Hotel",
  "MedicalQuestion",
  "Service",
  "Doctor",
  "Hospital",
] as const;

export type MergeableEntityType = (typeof MERGEABLE_ENTITY_TYPES)[number];

export const mergeDefinitionsSchema = z
  .object({
    entityType: z.enum(MERGEABLE_ENTITY_TYPES),
    survivorId: z.string().min(1, "Choose a record to keep"),
    loserId: z.string().min(1, "Choose a record to merge away"),
  })
  .refine((value) => value.survivorId !== value.loserId, {
    message: "Survivor and loser must be different records",
    path: ["loserId"],
  });

/* -------------------------------------------------------------------------
 * Task 9 — Leads list search params. Not RHF-bound (no `zodResolver`
 * involved), so `z.preprocess` is safe to use freely here — the generic-
 * inference friction it caused for `createLeadSchema` (see that schema's
 * own `optionalSelectId` note) is specific to react-hook-form's `Resolver`
 * typing, not a general Zod limitation.
 * ---------------------------------------------------------------------- */

// A URL search param that's present but empty (`?search=`) should behave
// exactly like the key being absent, not like an explicit empty value.
const emptyStringToUndefined = (value: unknown) => (value === "" ? undefined : value);
const optionalSearchParam = () => z.preprocess(emptyStringToUndefined, z.string().trim().optional());
const optionalSearchDate = () => z.preprocess(emptyStringToUndefined, z.coerce.date().optional());

export const listLeadsSearchParamsSchema = z.object({
  page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()).default(1),
  perPage: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().max(100).optional()).default(20),
  // Unknown values fall back to the default rather than erroring the page.
  sort: z.enum(["created_desc", "created_asc", "name_asc", "name_desc"]).catch("created_desc").default("created_desc"),
  search: optionalSearchParam(),
  dateFrom: optionalSearchDate(),
  dateTo: optionalSearchDate(),
  opDateFrom: optionalSearchDate(),
  opDateTo: optionalSearchDate(),
  agentId: optionalSearchParam(),
  teamId: optionalSearchParam(),
  stageId: optionalSearchParam(),
  sourceId: optionalSearchParam(),
  serviceId: optionalSearchParam(),
  tagId: optionalSearchParam(),
  // Absent/"false" both mean "don't filter" — collapsing them to the same
  // `false` here (rather than `undefined`) is fine since the service
  // treats them identically either way.
  needsCleanup: z.preprocess((value) => value === "true", z.boolean()),
  // Task 11 — mirror the `needsAttention` buckets of the same name, for
  // the Needs Attention dashboard's "View All" links.
  neverContacted: z.preprocess((value) => value === "true", z.boolean()),
  goingCold: z.preprocess((value) => value === "true", z.boolean()),
  awaitingDecision: z.preprocess((value) => value === "true", z.boolean()),
  // Task 3.3d — mirrors `needsAttention`'s own `priorityLeads` bucket.
  priorityLeads: z.preprocess((value) => value === "true", z.boolean()),
});

export type ListLeadsSearchParams = z.infer<typeof listLeadsSearchParamsSchema>;

/* -------------------------------------------------------------------------
 * Phase 2 Task 16 — Global Tasks list search params. Same
 * not-RHF-bound/`z.preprocess`-is-fine reasoning as `listLeadsSearchParamsSchema`
 * above.
 * ---------------------------------------------------------------------- */

export const listTasksSearchParamsSchema = z.object({
  page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()).default(1),
  perPage: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().max(100).optional()).default(20),
  // "mine" (default) vs "all" — a scope *toggle*, not a filter: the action
  // still independently verifies the caller is actually allowed to see
  // "all" (ADMIN or `viewAllLeads`) before honoring it, the same
  // "never trust a client-sent scope" discipline `listLeads` already
  // applies to its own `viewAll` computation.
  view: optionalSearchParam(),
  status: z.enum(TASK_STATUS_VALUES).optional(),
  dateFrom: optionalSearchDate(),
  dateTo: optionalSearchDate(),
  agentId: optionalSearchParam(),
  // Mirrors `needsAttention`'s own `tasksDueToday`/`tasksOverdue` buckets
  // exactly, for their dashboard "View All" links — same reasoning as
  // `listLeadsSearchParamsSchema`'s `neverContacted`/`goingCold`/
  // `awaitingDecision` booleans.
  dueToday: z.preprocess((value) => value === "true", z.boolean()),
  overdue: z.preprocess((value) => value === "true", z.boolean()),
});

export type ListTasksSearchParams = z.infer<typeof listTasksSearchParamsSchema>;

/* -------------------------------------------------------------------------
 * Phase 3 Task 3.1b — Patient module: record edits. Deliberately not in
 * lib/validation/patient-schema.ts — that file already exists and is the
 * Offer Builder's own `patientFormSchema`/`procedureFormSchema` (its
 * `PatientForm.tsx`/treatment-plan flow); reusing that name for this
 * CRM-side schema would either collide or, worse, quietly entangle two
 * schemas that need to stay independent. This lives in crm.ts instead,
 * the task's other offered location.
 *
 * Every field is independently optional and every key Prisma's own
 * `update()` sees with value `undefined` is left untouched, not cleared —
 * `updatePatient` (lib/services/patients.ts) passes this schema's parsed
 * output straight into `prisma.patient.update({ data })` with no extra
 * "which keys were actually provided" bookkeeping, relying on that native
 * behavior. There's deliberately no way to *clear* an already-set field
 * back to null through this schema yet (`optionalTrimmedText()` et al.
 * never produce `null`) — this task is the base service only; a real edit
 * form (Task 3.1d) can decide that UX once it exists, rather than this
 * foundational schema guessing at it now.
 * ---------------------------------------------------------------------- */

const optionalCountryCode = () =>
  z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim().toUpperCase();
      return trimmed ? trimmed : undefined;
    })
    .refine((value) => value === undefined || /^[A-Z]{2}$/.test(value), "Enter a 2-letter country code");

export const updatePatientSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").optional(),
  lastName: z.string().trim().min(1, "Last name is required").optional(),
  email: z.email("Enter a valid email").optional().or(z.literal("")),
  phone: optionalTrimmedText(),
  passportNo: optionalTrimmedText(),
  birthDate: optionalFormDate(),
  nativeLang: optionalTrimmedText(),
  contactLang: optionalTrimmedText(),
  addressLine: optionalTrimmedText(),
  zipCode: optionalTrimmedText(),
  city: optionalTrimmedText(),
  countryCode: optionalCountryCode(),
  weightKg: optionalFormNumber(0, 500, "Enter a valid weight (0-500 kg)"),
  heightCm: optionalFormNumber(0, 300, "Enter a valid height (0-300 cm)"),
});

export type UpdatePatientInput = z.infer<typeof updatePatientSchema>;

/** The action-level schema `app/actions/patients.ts`'s `updatePatient`
 * actually validates against (`updatePatientSchema` + `patientId`) — lives
 * here, not there, because a `"use server"` file may only export async
 * functions in a production build (`next build` enforces this; `next dev`/
 * `tsc` don't, which is how this schema ended up misplaced there in the
 * first place). `PatientRecordTab.tsx`'s form binds `zodResolver` directly
 * against this same instance, same triple-generic split every other
 * schema in this file with a `FormInput`/`Input` pair already uses. */
export const updatePatientActionSchema = updatePatientSchema.extend({ patientId: z.string().min(1) });
export type UpdatePatientActionInput = z.infer<typeof updatePatientActionSchema>;
export type UpdatePatientActionFormInput = z.input<typeof updatePatientActionSchema>;

/* -------------------------------------------------------------------------
 * Task 3.1c — Patient list search params. Not RHF-bound, same
 * not-RHF-bound/`z.preprocess`-is-fine reasoning as `listLeadsSearchParamsSchema`
 * above. `imported` is the one tri-state param here (unset/"true"/"false"
 * all mean something different — see `PatientFilters.imported`'s own note
 * in lib/services/patients.ts), so unlike the plain booleans below it can't
 * just collapse "anything other than true" to `false`.
 * ---------------------------------------------------------------------- */

export const listPatientsSearchParamsSchema = z.object({
  page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().optional()).default(1),
  // 25/page, per plan-phase3.md §3.1's list spec — distinct from Leads'
  // own 20/page default.
  perPage: z.preprocess(emptyStringToUndefined, z.coerce.number().int().positive().max(100).optional()).default(25),
  search: optionalSearchParam(),
  countryCode: optionalSearchParam(),
  needsCompletion: z.preprocess((value) => value === "true", z.boolean()),
  imported: z.preprocess(emptyStringToUndefined, z.enum(["true", "false"]).optional()).transform((value) => (value === undefined ? undefined : value === "true")),
  hasUpcomingOperation: z.preprocess((value) => value === "true", z.boolean()),
});

export type ListPatientsSearchParams = z.infer<typeof listPatientsSearchParamsSchema>;
