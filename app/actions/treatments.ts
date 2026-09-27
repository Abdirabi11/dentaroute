"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { calculatePricing } from "@/lib/pricing";
import { UserRole, type Prisma } from "@prisma/client";
import { parsePhone } from "@/lib/phone";
import { ensureLeadPatient } from "@/lib/services/leads";
import { calculateCompleteness } from "@/lib/services/patients";
import { HISTORY_PAGE_SIZE } from "@/lib/pagination";
import { requireSessionUser, type SessionUser } from "@/lib/session";
import { logAuditEvent } from "@/lib/audit";
import { createSafeAction } from "@/lib/safe-action";
import { getActiveDoctors, getActiveHospitals } from "@/lib/services/definitions";
import { getActiveBankAccounts } from "@/lib/services/bank-accounts";
import {
  saveTreatmentPlanSchema,
  updateTreatmentStatusSchema,
  deleteTreatmentPlanSchema,
} from "@/lib/validation/treatment-schema";
import type { Currency, PatientDetails, ToothCondition } from "@/lib/types";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";

export type SaveTreatmentPlanInput = z.infer<typeof saveTreatmentPlanSchema>;

export interface SavedTreatmentPlanSummary {
  id: string;
  patientName: string;
  caseId: string | null;
  status: string;
  currency: Currency;
  totalMinor: number;
  createdAt: string;
  /** `user.name`, falling back to `user.email`, then a literal "Unknown" —
   * both are nullable on `User` (prisma/schema.prisma). Shown as the
   * "Agent" column in the history list so an ADMIN can see who created
   * each offer. */
  agentName: string;
  /** SAAS-07: ISO string (matching `createdAt`'s own convention — this
   * codebase never returns a raw `Date` from a Server Action), or `null`
   * for a plan saved before this feature existed. Every plan saved from
   * now on always has one — see `saveTreatmentPlan`. */
  validUntil: string | null;
  /** The language this plan's PDF renders in, chosen by the agent at save
   * time (not the agent's own UI language) — lowercased from Prisma's
   * `Locale` enum to match `lib/pdf/resolve-locale.ts`'s convention. The
   * history page uses this, not the viewing agent's current UI locale, to
   * build each row's "Download PDF" link — re-downloading an offer must
   * always reproduce the language it was created in. */
  pdfLocale: PdfLocale;
}

/** SAAS-07: a saved offer is valid for 30 days from creation — matches the
 * "Valid 30 days from issue" copy `components/offer/OfferHeaderBanner.tsx`
 * has shown next to the Save button all along, which until now wasn't
 * backed by any real, persisted date. */
const OFFER_VALIDITY_DAYS = 30;

function computeValidUntil(from: Date): Date {
  const validUntil = new Date(from);
  validUntil.setDate(validUntil.getDate() + OFFER_VALIDITY_DAYS);
  return validUntil;
}

/**
 * `PlanTooth.conditions` (app/Zustand) can hold several simultaneous
 * findings — e.g. a tooth can be both Decayed and Fractured. Prisma's
 * `PlanTooth.condition` column (prisma/schema.prisma) is a single enum, so
 * this collapses the array to one value: MISSING wins outright (the app's
 * own toggle logic already treats it as exclusive of every other finding),
 * otherwise the first charted condition is kept and the rest are dropped.
 * Saving is therefore lossy today — widening the column to
 * `ToothCondition[]` would fix it, but that's a schema change this task
 * didn't ask for.
 */
function primaryCondition(conditions: ToothCondition[]): ToothCondition {
  if (conditions.includes("MISSING")) return "MISSING";
  return conditions[0] ?? "HEALTHY";
}

/**
 * Which existing patient a saved plan belongs to, so saving never creates a
 * second row for someone the CRM already knows:
 *   1. opened from a lead (`?leadId=`) -> that lead's patient record (every
 *      lead has one; provisioned here if somehow missing);
 *   2. otherwise, an active patient with exactly the same E.164 phone.
 * The builder's patient block is written back onto that record — only
 * fields the agent actually filled in, so a blank field never clears
 * stored data, and a phone is only set when none is on file (never
 * re-pointed from here). Name/email are mirrored to the linked lead(s) so
 * the lead page shows the same person. Returns `null` when there's no
 * match, and the caller creates a new patient as before.
 */
async function resolvePlanPatient(
  tx: Prisma.TransactionClient,
  clinicId: string,
  patient: SaveTreatmentPlanInput["patient"],
  leadId: string | null,
): Promise<string | null> {
  let patientId: string | null = null;
  if (leadId) {
    patientId = await ensureLeadPatient(tx, leadId);
  } else {
    const phoneE164 = patient.phone ? parsePhone(patient.phone).e164 : null;
    if (phoneE164) {
      const match = await tx.patient.findFirst({
        where: { clinicId, phoneE164, deletedAt: null, mergedIntoId: null },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      patientId = match?.id ?? null;
    }
  }
  if (!patientId) return null;

  const existing = await tx.patient.findUniqueOrThrow({
    where: { id: patientId },
    include: { _count: { select: { answers: true } } },
  });
  if (existing.clinicId !== clinicId) throw new Error("Patient not found");

  const filled = (value: string | undefined | null) => (value && value.trim() ? value.trim() : undefined);
  const newPhone = !existing.phoneE164 ? filled(patient.phone) : undefined;
  const parsedPhone = newPhone ? parsePhone(newPhone) : null;
  const next = {
    firstName: filled(patient.firstName) ?? existing.firstName,
    lastName: filled(patient.lastName) ?? existing.lastName,
    email: filled(patient.email) ?? existing.email,
    phoneE164: parsedPhone ? parsedPhone.e164 : existing.phoneE164,
    phoneInvalid: parsedPhone ? !parsedPhone.valid : existing.phoneInvalid,
  };

  await tx.patient.update({
    where: { id: patientId },
    data: {
      firstName: next.firstName,
      lastName: next.lastName,
      email: next.email,
      caseId: filled(patient.caseId),
      age: patient.age,
      gender: patient.gender,
      countryOfResidence: filled(patient.countryOfResidence),
      ...(newPhone && parsedPhone
        ? { phone: newPhone, phoneRaw: newPhone, phoneE164: parsedPhone.e164, phoneInvalid: !parsedPhone.valid }
        : {}),
      completeness: calculateCompleteness(
        { ...next, birthDate: existing.birthDate, countryCode: existing.countryCode, passportNo: existing.passportNo },
        existing._count.answers > 0,
      ),
    },
  });
  await tx.lead.updateMany({
    where: { patientId },
    data: { fullName: `${next.firstName} ${next.lastName}`.trim() || null, email: next.email },
  });

  return patientId;
}

export const saveTreatmentPlan = createSafeAction(
  saveTreatmentPlanSchema,
  requireSessionUser,
  async (offer, { id: userId, clinicId }) => {
    const pricing = calculatePricing({
      teeth: offer.teeth,
      currency: offer.currency,
      headlineDiscountPercent: offer.headlineDiscountPercent,
    });

    const firstName = offer.patient.firstName.trim() || "Unknown";
    const lastName = offer.patient.lastName.trim() || "Patient";
    const title = `${firstName} ${lastName} — Treatment Plan`;

    return prisma.$transaction(async (tx) => {
      // Ownership-checked `connect`s for the 3 optional CRM definitions —
      // combining the id lookup with `clinicId` in one `findFirst` means a
      // spoofed or cross-tenant id simply doesn't resolve (thrown below),
      // rather than silently attaching another clinic's doctor/hospital/
      // bank account to this plan.
      const [doctorRow, hospitalRow, bankAccountRow, leadRow] = await Promise.all([
        offer.doctorId ? tx.doctor.findFirst({ where: { id: offer.doctorId, clinicId }, select: { id: true } }) : null,
        offer.hospitalId ? tx.hospital.findFirst({ where: { id: offer.hospitalId, clinicId }, select: { id: true } }) : null,
        offer.bankAccountId
          ? tx.bankAccount.findFirst({ where: { id: offer.bankAccountId, clinicId }, select: { id: true } })
          : null,
        // Agent Speed & Performance Metrics — ownership-checked the same
        // way as doctor/hospital/bankAccount above: a spoofed or
        // cross-tenant `leadId` simply doesn't resolve, so `planAssignedAt`
        // is never stamped on a lead outside the caller's own clinic.
        offer.leadId
          ? tx.lead.findFirst({ where: { id: offer.leadId, clinicId }, select: { id: true, planAssignedAt: true } })
          : null,
      ]);
      if (offer.doctorId && !doctorRow) throw new Error("Doctor not found");
      if (offer.hospitalId && !hospitalRow) throw new Error("Hospital not found");
      if (offer.bankAccountId && !bankAccountRow) throw new Error("Bank account not found");

      // Attach to the patient the CRM already has (see `resolvePlanPatient`);
      // only a genuinely unknown person gets a new patient row.
      const existingPatientId = await resolvePlanPatient(tx, clinicId, offer.patient, leadRow?.id ?? null);

      // Nested creates return their generated rows (via `include`), giving
      // us the visit/tooth ids the second pass needs to attach procedures
      // — Prisma has no way to cross-reference sibling nested creates by a
      // natural key (visitNumber/fdiNumber) within a single write.
      const plan = await tx.treatmentPlan.create({
        data: {
          // `clinic`/`user` use relation `connect` rather than the scalar
          // `clinicId`/`userId` FK fields, because Prisma's generated input
          // type is a union of a fully-"checked" (relation) shape and a
          // fully-"unchecked" (scalar FK) shape — mixing a scalar FK with a
          // nested relation `create` (patient, below) doesn't type-check.
          clinic: { connect: { id: clinicId } },
          user: { connect: { id: userId } },
          doctor: offer.doctorId ? { connect: { id: offer.doctorId } } : undefined,
          hospital: offer.hospitalId ? { connect: { id: offer.hospitalId } } : undefined,
          bankAccount: offer.bankAccountId ? { connect: { id: offer.bankAccountId } } : undefined,
          title,
          currency: offer.currency,
          // Prisma's `Locale` enum is uppercase (matching every other enum
          // in this schema); `offer.pdfLocale` is lowercase (matching
          // `PdfLocale`/BCP-47 convention) — this is the one write-side
          // boundary where the two meet. `mapTreatmentPlanToOfferData`
          // lowercases it back on the way out.
          pdfLocale: offer.pdfLocale.toUpperCase() as "EN" | "TR" | "AR",
          subtotalMinor: pricing.subtotalMinor,
          headlineDiscountMinor: pricing.headlineDiscountMinor,
          effectiveDiscountMinor: pricing.effectiveDiscountMinor,
          totalMinor: pricing.totalMinor,
          validUntil: computeValidUntil(new Date()),
          patient: existingPatientId
            ? { connect: { id: existingPatientId } }
            : {
                create: {
                  clinicId,
                  firstName,
                  lastName,
                  email: offer.patient.email || undefined,
                  phone: offer.patient.phone || undefined,
                  caseId: offer.patient.caseId || undefined,
                  age: offer.patient.age,
                  gender: offer.patient.gender,
                  countryOfResidence: offer.patient.countryOfResidence || undefined,
                },
              },
          visits: {
            create: offer.visits.map((visit) => ({
              visitNumber: visit.visitNumber,
              label: visit.label,
              scheduledDate: visit.scheduledDate ? new Date(visit.scheduledDate) : undefined,
            })),
          },
          planTeeth: {
            create: offer.teeth.map((tooth) => ({
              fdiNumber: tooth.fdiNumber,
              condition: primaryCondition(tooth.conditions),
              notes: tooth.notes,
            })),
          },
        },
        include: { visits: true, planTeeth: true },
      });

      const visitIdByNumber = new Map(plan.visits.map((v) => [v.visitNumber, v.id]));
      const toothIdByFdi = new Map(plan.planTeeth.map((t) => [t.fdiNumber, t.id]));

      const procedureRows = offer.teeth.flatMap((tooth) => {
        const planToothId = toothIdByFdi.get(tooth.fdiNumber);
        if (!planToothId) return [];
        return tooth.procedures.flatMap((procedure) => {
          const treatmentVisitId = visitIdByNumber.get(procedure.visitNumber);
          if (!treatmentVisitId) return [];
          return [
            {
              planToothId,
              treatmentVisitId,
              procedureType: procedure.procedureType,
              description: procedure.description,
              // `procedure.catalogItemId` (lib/types.ts) is intentionally
              // omitted: `ToothProcedure` (prisma/schema.prisma) has no
              // column for it yet. Safely dropped here rather than
              // erroring — the auto-filled `description`/`unitPriceMinor`
              // values it produced still save normally, the link back to
              // the catalog item just doesn't round-trip through a save +
              // resume (the catalog `<select>` falls back to "Custom /
              // Manual Entry" on reload).
              unitPriceMinor: procedure.unitPriceMinor,
              quantity: procedure.quantity,
            },
          ];
        });
      });

      if (procedureRows.length > 0) {
        await tx.toothProcedure.createMany({ data: procedureRows });
      }

      // Agent Speed & Performance Metrics — set at most once, the first
      // time a plan is ever assigned to this lead (guarded by
      // `!leadRow.planAssignedAt`), matching `updateLeadStage`'s own
      // "only if currently null" convention for the other two cache
      // timestamps.
      if (leadRow && !leadRow.planAssignedAt) {
        await tx.lead.update({ where: { id: leadRow.id }, data: { planAssignedAt: new Date() } });
      }

      return { id: plan.id };
    }).then(async (result) => {
      await logAuditEvent({
        userId,
        clinicId,
        action: "CREATE",
        entityType: "TREATMENT_PLAN",
        entityId: result.id,
        details: { patientName: `${firstName} ${lastName}`.trim(), totalMinor: pricing.totalMinor },
      });
      return result;
    });
  },
);

export interface TreatmentPlansPage {
  items: SavedTreatmentPlanSummary[];
  totalCount: number;
}

export async function getTreatmentPlans(page = 1): Promise<TreatmentPlansPage> {
  const sessionUser = await requireSessionUser();
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;

  // Every clinic member sees every plan scoped to their clinic; an AGENT is
  // further restricted to only the plans they personally created. ADMIN
  // sees the whole clinic's history — matches this task's RBAC spec.
  // `deletedAt: null` (SEC-07) excludes soft-deleted plans — they're
  // retained in Postgres for the audit trail, not for display here.
  const where = {
    clinicId: sessionUser.clinicId,
    deletedAt: null,
    ...(sessionUser.role === UserRole.AGENT ? { userId: sessionUser.id } : {}),
  };

  const [plans, totalCount] = await Promise.all([
    prisma.treatmentPlan.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { patient: true, user: true },
      skip: (safePage - 1) * HISTORY_PAGE_SIZE,
      take: HISTORY_PAGE_SIZE,
    }),
    prisma.treatmentPlan.count({ where }),
  ]);

  return {
    items: plans.map((plan) => ({
      id: plan.id,
      patientName: `${plan.patient.firstName} ${plan.patient.lastName}`.trim(),
      caseId: plan.patient.caseId,
      status: plan.status,
      currency: plan.currency,
      totalMinor: plan.totalMinor,
      createdAt: plan.createdAt.toISOString(),
      agentName: plan.user.name || plan.user.email || "Unknown",
      validUntil: plan.validUntil ? plan.validUntil.toISOString() : null,
      // Lowercased from Prisma's `Locale` enum — `include` (not `select`)
      // above already returns every scalar column, `pdfLocale` included.
      pdfLocale: plan.pdfLocale.toLowerCase() as PdfLocale,
    })),
    totalCount,
  };
}

/**
 * Shared ownership gate for every single-plan mutation/read below.
 * Clinic-scoping applies to every role (an ADMIN of one clinic still can't
 * reach another clinic's data — there's only one clinic in this product
 * today, but the schema's own multi-tenancy invariant requires this
 * regardless); the extra `userId` check only applies to AGENT, per this
 * task's spec. Throws — rather than silently no-op'ing — so a permission
 * bug fails loudly instead of quietly doing nothing.
 *
 * Takes an already-resolved `sessionUser` rather than calling
 * `requireSessionUser()` itself: `updateTreatmentStatus`/
 * `deleteTreatmentPlan` now get their user from `createSafeAction`'s own
 * `authFn` call (lib/safe-action.ts) before this ever runs, so having this
 * re-fetch it too would just be a second, redundant Postgres round trip
 * for the same row.
 */
async function assertCanAccessPlan(sessionUser: SessionUser, planId: string): Promise<void> {
  const plan = await prisma.treatmentPlan.findUnique({
    where: { id: planId },
    select: { clinicId: true, userId: true, deletedAt: true },
  });
  // SEC-07: a soft-deleted plan is "not found" for every purpose this
  // gate protects (status edits, delete) — same treatment as a plan
  // outside the caller's clinic, not a distinct third outcome.
  if (!plan || plan.clinicId !== sessionUser.clinicId || plan.deletedAt) {
    throw new Error("Treatment plan not found");
  }
  if (sessionUser.role === UserRole.AGENT && plan.userId !== sessionUser.id) {
    throw new Error("You do not have permission to access this treatment plan");
  }
}

/** Inline status edit from the history list. `newStatus` used to arrive as
 * a plain string checked by hand against `EDITABLE_STATUSES` — now
 * `updateTreatmentStatusSchema` (lib/validation/treatment-schema.ts)
 * enforces the same four values (EXPIRED excluded — nothing in the UI
 * should ever set it directly) before this handler ever runs, so the
 * manual check is gone, not just moved. */
export const updateTreatmentStatus = createSafeAction(
  updateTreatmentStatusSchema,
  requireSessionUser,
  async ({ id, newStatus }, sessionUser) => {
    await assertCanAccessPlan(sessionUser, id);

    await prisma.treatmentPlan.update({
      where: { id },
      data: { status: newStatus },
    });

    await logAuditEvent({
      userId: sessionUser.id,
      clinicId: sessionUser.clinicId,
      action: "UPDATE",
      entityType: "TREATMENT_PLAN",
      entityId: id,
      details: { newStatus },
    });

    revalidatePath("/history");
  },
);

/**
 * Full plan for resume-editing and per-plan PDF export — patient, every
 * visit, every tooth, and every tooth's procedures (each procedure's
 * `treatmentVisit` is included so `mapTreatmentPlanToOfferData` can recover
 * its `visitNumber`, since `ToothProcedure` only stores a `treatmentVisitId`
 * FK). See `lib/treatment-plan-mapping.ts` for the reverse mapping.
 *
 * Ownership-gated: returns `null` — the same shape a genuinely missing id
 * produces — for a plan outside the caller's clinic, or (for an AGENT)
 * owned by a different user. Callers already treat `null` as "not found"
 * (`notFound()` in app/(protected)/create/[id]/page.tsx, a 404 JSON body in
 * app/api/offer/pdf/[id]/route.tsx), so an unauthorized request reads as
 * "doesn't exist" rather than confirming a plan exists that the caller just
 * can't open — not something this task's spec asked for explicitly, but the
 * same class of gap item 3 was written to close for delete/status, and
 * leaving resume-editing/PDF export unguarded would make the rest of the
 * RBAC work pointless (an agent could still open or export any plan by id).
 */
export async function getTreatmentPlanById(id: string) {
  const sessionUser = await requireSessionUser();
  const plan = await prisma.treatmentPlan.findUnique({
    where: { id },
    include: {
      patient: true,
      visits: { orderBy: { visitNumber: "asc" } },
      planTeeth: {
        include: {
          procedures: { include: { treatmentVisit: true } },
        },
      },
      // Full records (not just the scalar *Id columns, always present
      // regardless of `include`) — both consumers of this function need
      // them: `app/api/offer/pdf/[id]/route.tsx` renders them straight onto
      // the PDF, and the Zustand resume-editing path only needs the ids
      // `mapTreatmentPlanToOfferData` already plucks off the scalars.
      doctor: true,
      hospital: true,
      bankAccount: true,
    },
  });

  // SEC-07: `deletedAt` set means "not found" here too — otherwise a
  // soft-deleted plan could still be resumed for editing or have its PDF
  // regenerated (app/api/offer/pdf/[id]/route.tsx both call this), which
  // would defeat the point of soft-deleting it in the first place.
  if (!plan || plan.clinicId !== sessionUser.clinicId || plan.deletedAt) return null;
  if (sessionUser.role === UserRole.AGENT && plan.userId !== sessionUser.id) return null;

  return plan;
}

export type TreatmentPlanDetail = Awaited<ReturnType<typeof getTreatmentPlanById>>;

/**
 * SEC-07: soft delete — sets `deletedAt` instead of running a real
 * `DELETE`. A plan's full history (visits, teeth, priced procedures) is
 * medical + financial data; the previous hard delete cascaded through
 * `TreatmentVisit`/`PlanTooth`/`ToothProcedure` (`onDelete: Cascade` in
 * prisma/schema.prisma) and destroyed all of it permanently, with no
 * record it ever existed. An `UPDATE` doesn't trigger those cascades, so
 * every child row is retained exactly as it was, unlike before.
 *
 * The `Patient` row is still left alone either way: it isn't owned by a
 * single plan, and a real clinic may want it to survive for a future plan
 * regardless of what happens to this one.
 */
export const deleteTreatmentPlan = createSafeAction(
  deleteTreatmentPlanSchema,
  requireSessionUser,
  async ({ id }, sessionUser) => {
    await assertCanAccessPlan(sessionUser, id);

    await prisma.treatmentPlan.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await logAuditEvent({
      userId: sessionUser.id,
      clinicId: sessionUser.clinicId,
      action: "SOFT_DELETE",
      entityType: "TREATMENT_PLAN",
      entityId: id,
    });

    revalidatePath("/history");
  },
);

export interface OfferAssignmentOption {
  id: string;
  label: string;
}

/**
 * Populates the 3 dropdowns in `components/offer/TreatmentAssignments.tsx`
 * while an offer is being built. Deliberately a *separate*, lean,
 * `requireSessionUser()`-gated read rather than reusing `getDoctors`/
 * `getHospitals` (app/actions/definitions.ts) or `getBankAccounts`
 * (app/actions/bank-accounts.ts) — those stay `requireAdminUser()`-gated
 * for the definitions-management pages (including archived rows + usage
 * counts), which is a different concern from "any clinic member picking an
 * active one while building an offer." Only `{id, label}` is exposed —
 * never a bank account's IBAN/SWIFT — since any signed-in agent can call
 * this.
 */
export async function getOfferAssignmentOptions(): Promise<{
  doctors: OfferAssignmentOption[];
  hospitals: OfferAssignmentOption[];
  bankAccounts: OfferAssignmentOption[];
}> {
  const sessionUser = await requireSessionUser();

  const [doctors, hospitals, bankAccounts] = await Promise.all([
    getActiveDoctors(sessionUser.clinicId),
    getActiveHospitals(sessionUser.clinicId),
    getActiveBankAccounts(sessionUser.clinicId),
  ]);

  return {
    doctors: doctors.map((doctor) => ({
      id: doctor.id,
      label: doctor.title ? `${doctor.title} ${doctor.fullName}` : doctor.fullName,
    })),
    hospitals: hospitals.map((hospital) => ({ id: hospital.id, label: hospital.name })),
    bankAccounts: bankAccounts.map((bankAccount) => ({
      id: bankAccount.id,
      label: `${bankAccount.label} (${bankAccount.currency})`,
    })),
  };
}

export interface ResolvedOfferAssignments {
  doctor: { fullName: string; title: string | null; specialty: string | null } | null;
  hospital: { name: string; address: string | null } | null;
  bankAccount: { bankName: string; accountHolder: string; iban: string; swift: string | null; currency: string } | null;
}

/**
 * Resolves the optional doctor/hospital/bankAccount ids the *ad-hoc* PDF
 * export (`app/api/offer/pdf/route.tsx`, unsaved live Zustand state) sends
 * into full records, scoped to `clinicId` — used instead of
 * `getTreatmentPlanById`'s own `include` because that route has no saved
 * plan row to include from. An id that doesn't resolve (missing, or
 * belonging to another clinic) is silently treated as "not selected"
 * rather than thrown: this route's whole posture is "never block a PDF
 * export over this," and it must never leak another clinic's data for a
 * spoofed id either.
 */
export interface PrehydrationData {
  /** `null` when no `patientId` was given, or it didn't resolve to a real
   * row in the caller's own clinic — the Offer Builder falls back to its
   * usual blank patient in either case, same lenient posture as
   * `resolveOfferAssignments` above. Deliberately omits `caseId`: a case
   * reference is per-*offer*, not per-patient (a returning patient's new
   * offer gets its own fresh one, generated client-side, not the one their
   * last treatment plan happened to have). */
  patient: Omit<PatientDetails, "caseId"> | null;
  /** `CatalogItem` ids linked to the Lead's assigned `Service`s (via
   * `Service.catalogItemId`) — de-duplicated, and only ever non-empty when
   * a `leadId` was given and resolved. See `recommendedCatalogItemIds` on
   * lib/store/offer-store.ts's `OfferState` for why this can't become real
   * procedures automatically. */
  recommendedCatalogItemIds: string[];
}

/**
 * Bridges the CRM into the Offer Builder: `/create?patientId=&leadId=`
 * (CreateOfferPage, app/[locale]/(protected)/create/page.tsx) calls this
 * once, server-side, and hands the result to `CreateOfferPageClient.tsx`
 * to seed the Zustand store with. Both ids are optional and independent —
 * either can arrive alone (e.g. a patient with no known originating lead,
 * or — not currently linked from anywhere in this app, but a legitimate
 * caller — a lead whose patient isn't resolved yet) — and each is
 * silently ignored if it doesn't resolve to a row in the caller's own
 * clinic, rather than throwing: a bad/stale id here should degrade to "no
 * prefill," never block a new offer from being started at all.
 */
export async function getPrehydrationData(patientId?: string, leadId?: string): Promise<PrehydrationData> {
  const sessionUser = await requireSessionUser();

  const [patientRow, leadRow] = await Promise.all([
    patientId
      ? prisma.patient.findFirst({
          where: { id: patientId, clinicId: sessionUser.clinicId, deletedAt: null },
          select: {
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            age: true,
            gender: true,
            countryOfResidence: true,
          },
        })
      : null,
    leadId
      ? prisma.lead.findFirst({
          where: { id: leadId, clinicId: sessionUser.clinicId },
          select: { services: { select: { service: { select: { catalogItemId: true } } } } },
        })
      : null,
  ]);

  const recommendedCatalogItemIds = leadRow
    ? Array.from(
        new Set(leadRow.services.map((link) => link.service.catalogItemId).filter((id): id is string => Boolean(id))),
      )
    : [];

  return {
    patient: patientRow
      ? {
          firstName: patientRow.firstName,
          lastName: patientRow.lastName,
          email: patientRow.email ?? undefined,
          phone: patientRow.phone ?? undefined,
          age: patientRow.age ?? undefined,
          gender: patientRow.gender ?? undefined,
          countryOfResidence: patientRow.countryOfResidence ?? undefined,
        }
      : null,
    recommendedCatalogItemIds,
  };
}

export async function resolveOfferAssignments(
  clinicId: string,
  ids: { doctorId?: string | null; hospitalId?: string | null; bankAccountId?: string | null },
): Promise<ResolvedOfferAssignments> {
  const [doctor, hospital, bankAccount] = await Promise.all([
    ids.doctorId
      ? prisma.doctor.findFirst({
          where: { id: ids.doctorId, clinicId },
          select: { fullName: true, title: true, specialty: true },
        })
      : null,
    ids.hospitalId
      ? prisma.hospital.findFirst({ where: { id: ids.hospitalId, clinicId }, select: { name: true, address: true } })
      : null,
    ids.bankAccountId
      ? prisma.bankAccount.findFirst({
          where: { id: ids.bankAccountId, clinicId },
          select: { bankName: true, accountHolder: true, iban: true, swift: true, currency: true },
        })
      : null,
  ]);

  return { doctor: doctor ?? null, hospital: hospital ?? null, bankAccount: bankAccount ?? null };
}
