"use server";

import { z } from "zod";
import type { Patient } from "@prisma/client";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { listPatientsSearchParamsSchema, updatePatientActionSchema } from "@/lib/validation/crm";
import {
  getPatientById as getPatientByIdService,
  listPatientEnquiries as listPatientEnquiriesService,
  listPatientMedicalAnswers as listPatientMedicalAnswersService,
  listPatients as listPatientsService,
  listPatientOptions as listPatientOptionsService,
  listPatientTreatmentPlans as listPatientTreatmentPlansService,
  updatePatient as updatePatientService,
  type PatientEnquiryRow,
  type PatientListRow,
  type PatientMedicalAnswerRow,
  type PatientTreatmentPlanRow,
} from "@/lib/services/patients";

/* -------------------------------------------------------------------------
 * Phase 3 Task 3.1b — Patient Server Actions. `requireSessionUser`, not
 * `requireAdminUser` — patient records are clinic-wide CRM data, visible to
 * every agent the same way Leads/Operations already are; only Reports,
 * Team, and Data Import are the ADMIN-only exceptions in this app.
 * ---------------------------------------------------------------------- */

/** ISO-string DTO — this codebase never returns a raw `Date` from a Server
 * Action. Exposes the full row (this task is the base service; a later
 * task's detail tabs can narrow what's actually rendered). */
export interface PatientDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  caseId: string | null;
  dateOfBirth: string | null;
  age: number | null;
  gender: string | null;
  countryOfResidence: string | null;
  phoneRaw: string;
  phoneE164: string | null;
  phoneInvalid: boolean;
  passportNo: string | null;
  birthDate: string | null;
  nativeLang: string | null;
  contactLang: string | null;
  addressLine: string | null;
  zipCode: string | null;
  city: string | null;
  countryCode: string | null;
  weightKg: number | null;
  heightCm: number | null;
  completeness: number;
  importedFrom: string | null;
  importedAt: string | null;
  externalId: string | null;
  mergedIntoId: string | null;
  mergedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toPatientDto(patient: Patient): PatientDto {
  return {
    id: patient.id,
    firstName: patient.firstName,
    lastName: patient.lastName,
    email: patient.email,
    phone: patient.phone,
    caseId: patient.caseId,
    dateOfBirth: patient.dateOfBirth ? patient.dateOfBirth.toISOString() : null,
    age: patient.age,
    gender: patient.gender,
    countryOfResidence: patient.countryOfResidence,
    phoneRaw: patient.phoneRaw,
    phoneE164: patient.phoneE164,
    phoneInvalid: patient.phoneInvalid,
    passportNo: patient.passportNo,
    birthDate: patient.birthDate ? patient.birthDate.toISOString() : null,
    nativeLang: patient.nativeLang,
    contactLang: patient.contactLang,
    addressLine: patient.addressLine,
    zipCode: patient.zipCode,
    city: patient.city,
    countryCode: patient.countryCode,
    weightKg: patient.weightKg,
    heightCm: patient.heightCm,
    completeness: patient.completeness,
    importedFrom: patient.importedFrom,
    importedAt: patient.importedAt ? patient.importedAt.toISOString() : null,
    externalId: patient.externalId,
    mergedIntoId: patient.mergedIntoId,
    mergedAt: patient.mergedAt ? patient.mergedAt.toISOString() : null,
    createdAt: patient.createdAt.toISOString(),
    updatedAt: patient.updatedAt.toISOString(),
  };
}

const getPatientByIdSchema = z.object({ patientId: z.string().min(1) });

/** Ownership (does this id belong to my clinic) and the `VIEWED` audit
 * write both happen inside `getPatientById` (lib/services/patients.ts) —
 * this action's only job is auth + input shape. */
export const getPatientById = createSafeAction(getPatientByIdSchema, requireSessionUser, async ({ patientId }, user) => {
  const patient = await getPatientByIdService(user.clinicId, patientId, user.id);
  if (!patient) throw new Error("Patient not found");
  return toPatientDto(patient);
});

export const updatePatient = createSafeAction(updatePatientActionSchema, requireSessionUser, async (parsed, user) => {
  const { patientId, ...input } = parsed;
  const patient = await updatePatientService(user.clinicId, user.id, patientId, input);
  return toPatientDto(patient);
});

/* -------------------------------------------------------------------------
 * Task 3.1c — Patient list. Same shape as app/actions/leads.ts's own
 * `listLeads`: a plain async function (not `createSafeAction`-wrapped —
 * this reads the page's own `searchParams`, not a form submission with
 * field-level errors to report), narrow row DTO, `viewAll` computed from
 * the session and never trusted from the client.
 * ---------------------------------------------------------------------- */

export interface PatientListRowDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  phoneE164: string | null;
  phoneInvalid: boolean;
  countryCode: string | null;
  completeness: number;
  importedFrom: string | null;
  createdAt: string;
}

export interface ListPatientsResultDto {
  rows: PatientListRowDto[];
  total: number;
}

function toPatientListRowDto(patient: PatientListRow): PatientListRowDto {
  return {
    id: patient.id,
    firstName: patient.firstName,
    lastName: patient.lastName,
    email: patient.email,
    phone: patient.phone,
    phoneE164: patient.phoneE164,
    phoneInvalid: patient.phoneInvalid,
    countryCode: patient.countryCode,
    completeness: patient.completeness,
    importedFrom: patient.importedFrom,
    createdAt: patient.createdAt.toISOString(),
  };
}

export async function listPatients(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ListPatientsResultDto> {
  const sessionUser = await requireSessionUser();

  const flatParams = Object.fromEntries(
    Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const parsed = listPatientsSearchParamsSchema.parse(flatParams);
  const viewAll = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;

  const result = await listPatientsService({
    clinicId: sessionUser.clinicId,
    scope: { userId: sessionUser.id, viewAll },
    filters: {
      search: parsed.search,
      countryCode: parsed.countryCode,
      needsCompletion: parsed.needsCompletion,
      imported: parsed.imported,
      hasUpcomingOperation: parsed.hasUpcomingOperation,
    },
    page: parsed.page,
    perPage: parsed.perPage,
  });

  return { rows: result.rows.map(toPatientListRowDto), total: result.total };
}

export interface PatientOptionDto {
  id: string;
  firstName: string;
  lastName: string;
}

/** Every patient visible to the current user, names only — for pickers.
 * Unpaginated on purpose: `listPatients` caps `perPage` at 100, which would
 * silently drop patients from a picker. */
export async function listPatientOptions(): Promise<PatientOptionDto[]> {
  const sessionUser = await requireSessionUser();
  const viewAll = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;
  return listPatientOptionsService(sessionUser.clinicId, { userId: sessionUser.id, viewAll });
}

/* -------------------------------------------------------------------------
 * Task 3.1d — Patient detail tabs. Plain reads, not `createSafeAction`-
 * wrapped — same reasoning as `app/actions/leads.ts`'s `getLeadById`: these
 * are page-load fetches, not form submissions with field-level errors to
 * report. Each is scoped to `sessionUser.clinicId` inside its service
 * function, never trusting a client-supplied clinic.
 * ---------------------------------------------------------------------- */

export interface PatientEnquiryDto {
  id: string;
  createdAt: string;
  source: { name: string };
  assignedTo: { name: string | null; email: string | null } | null;
  stage: { name: string; color: string; kind: string };
}

function toPatientEnquiryDto(lead: PatientEnquiryRow): PatientEnquiryDto {
  return {
    id: lead.id,
    createdAt: lead.createdAt.toISOString(),
    source: { name: lead.source.name },
    assignedTo: lead.assignedTo ? { name: lead.assignedTo.name, email: lead.assignedTo.email } : null,
    stage: { name: lead.stage.name, color: lead.stage.color, kind: lead.stage.kind },
  };
}

export async function listPatientEnquiries(patientId: string): Promise<PatientEnquiryDto[]> {
  const sessionUser = await requireSessionUser();
  const leads = await listPatientEnquiriesService(sessionUser.clinicId, patientId);
  return leads.map(toPatientEnquiryDto);
}

export interface PatientTreatmentPlanDto {
  id: string;
  title: string;
  status: string;
  currency: string;
  totalMinor: number;
  createdAt: string;
  validUntil: string | null;
}

function toPatientTreatmentPlanDto(plan: PatientTreatmentPlanRow): PatientTreatmentPlanDto {
  return {
    id: plan.id,
    title: plan.title,
    status: plan.status,
    currency: plan.currency,
    totalMinor: plan.totalMinor,
    createdAt: plan.createdAt.toISOString(),
    validUntil: plan.validUntil ? plan.validUntil.toISOString() : null,
  };
}

export async function listPatientTreatmentPlans(patientId: string): Promise<PatientTreatmentPlanDto[]> {
  const sessionUser = await requireSessionUser();
  const plans = await listPatientTreatmentPlansService(sessionUser.clinicId, patientId);
  return plans.map(toPatientTreatmentPlanDto);
}

export interface PatientMedicalAnswerDto {
  id: string;
  value: string | null;
  detail: string | null;
  question: { textEn: string; isCritical: boolean; answerType: string };
}

function toPatientMedicalAnswerDto(answer: PatientMedicalAnswerRow): PatientMedicalAnswerDto {
  return {
    id: answer.id,
    value: answer.value,
    detail: answer.detail,
    question: {
      textEn: answer.question.textEn,
      isCritical: answer.question.isCritical,
      answerType: answer.question.answerType,
    },
  };
}

export async function listPatientMedicalAnswers(patientId: string): Promise<PatientMedicalAnswerDto[]> {
  const sessionUser = await requireSessionUser();
  const answers = await listPatientMedicalAnswersService(sessionUser.clinicId, patientId);
  return answers.map(toPatientMedicalAnswerDto);
}
