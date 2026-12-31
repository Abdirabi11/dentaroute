import "dotenv/config";
import bcrypt from "bcryptjs";
import type { ActivityType, CallStatus, Currency, Gender, PlanStatus, Prisma, ProcedureType, TaskType, ToothCondition } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getClinicTodayBoundaries } from "@/lib/datetime";
import { DEMO_CLINIC_ID, DEMO_EMAIL, DEMO_PASSWORD } from "@/lib/demo";
import { calculatePricing } from "@/lib/pricing";
import { runClinicAudit } from "@/lib/services/audit";
import { getOwnerBoard } from "@/lib/services/owner";
import { calculateCompleteness } from "@/lib/services/patients";
import { getMoneyOnTable } from "@/lib/services/rescue";
import { FIRST_CONTACT_SLA_MINUTES, recomputeNextActionDueAt, SYSTEM_ACTOR_ID } from "@/lib/services/sla";
import { seedCrm } from "../prisma/seed/crm";

/* -------------------------------------------------------------------------
 * Public demo account: one clinic, its owner login, three agents and ten
 * synthetic patients spread across the pipeline.
 *
 *   npm run seed:demo
 *
 * Re-running resets the demo: everything in the demo clinic is deleted and
 * rebuilt, including whatever visitors added. Every delete is filtered on
 * `DEMO_CLINIC_ID`, so no other clinic is touched, and the whole reset is
 * one transaction, so a failure leaves the previous demo data in place.
 *
 * Dates are relative to now. The "today" numbers on the owner's board go
 * quiet after a day, so re-run it to freshen the demo.
 *
 * Nobody here is real: emails use the reserved example.com domain and phone
 * numbers come from ranges regulators reserve for fiction. (libphonenumber
 * rejects the UK range as unassigned, so numbers are stored directly.)
 * ---------------------------------------------------------------------- */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Generous: many small writes to a possibly remote database. */
const TX_TIMEOUT_MS = 180_000;
const TIMEZONE = "Europe/Istanbul";

type Tx = Prisma.TransactionClient;
type AgentKey = "emily" | "marco" | "deniz";

const AGENTS: Record<AgentKey, { name: string; email: string; team: string }> = {
  emily: { name: "Emily Carter", email: "emily.carter@dentaloffer.demo", team: "English" },
  marco: { name: "Marco Bianchi", email: "marco.bianchi@dentaloffer.demo", team: "German" },
  deniz: { name: "Deniz Aksoy", email: "deniz.aksoy@dentaloffer.demo", team: "English" },
};

const PRICES = { IMPLANT: 65_000, ABUTMENT: 15_000, CROWN: 24_000, VENEER: 28_000, ROOT_CANAL: 18_000, EXTRACTION: 6_000, BONE_GRAFT: 35_000, WHITENING: 22_000, FILLING: 7_000 } as const satisfies Partial<Record<ProcedureType, number>>;
type PricedProcedure = keyof typeof PRICES;

interface ToothSeed {
  fdi: number;
  condition: ToothCondition;
  /** [procedure, visit number] */
  procedures: [PricedProcedure, 1 | 2][];
}

const implantTeeth = (...fdi: number[]): ToothSeed[] =>
  fdi.map((n) => ({ fdi: n, condition: "MISSING", procedures: [["IMPLANT", 1], ["ABUTMENT", 2], ["CROWN", 2]] }));
const veneerTeeth = (...fdi: number[]): ToothSeed[] => fdi.map((n) => ({ fdi: n, condition: "HEALTHY", procedures: [["VENEER", 1]] }));
const crownTeeth = (...fdi: number[]): ToothSeed[] =>
  fdi.map((n) => ({ fdi: n, condition: "DECAYED", procedures: [["ROOT_CANAL", 1], ["CROWN", 2]] }));

const FRONT_SIX = [13, 12, 11, 21, 22, 23];
const FRONT_TEN = [15, 14, ...FRONT_SIX, 24, 25];

interface PlanSeed {
  status: PlanStatus;
  currency: Currency;
  discountPercent: number;
  createdAt: Date;
  teeth: ToothSeed[];
}

interface CallSeed {
  at: Date;
  status: CallStatus;
  seconds: number;
  notes?: string;
}

interface LeadSeed {
  firstName: string;
  lastName: string;
  gender: Gender;
  age: number;
  phone: string;
  country: string;
  countryName: string;
  lang: string;
  source: string;
  service: string;
  stage: string;
  agent: AgentKey | null;
  createdAt: Date;
  assignedAt?: Date;
  isRotting?: boolean;
  depositReceivedAt?: Date;
  urgency?: string;
  hasXray?: boolean;
  /** Oldest first; the last one is the current offer. */
  plans: PlanSeed[];
  calls?: CallSeed[];
  notes?: { at: Date; body: string }[];
  /** Other timeline entries. `by` defaults to the assigned agent. */
  events?: { at: Date; type: ActivityType; by?: AgentKey | "owner" | "system"; body?: string; meta?: Prisma.InputJsonObject; toStage?: string }[];
  tasks?: { title: string; type: TaskType; dueAt: Date }[];
  chat?: { at: Date; from: "patient" | "agent"; body: string }[];
}

/** The ten demo leads. A function because every date is relative to `now`. */
function buildLeads(now: Date, todayStart: Date, agentIds: Record<AgentKey, string>): LeadSeed[] {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const ahead = (ms: number) => new Date(now.getTime() + ms);
  /** `ms` ago, but never before today started (a run just after midnight). */
  const today = (ms: number) => new Date(Math.max(now.getTime() - ms, todayStart.getTime()));
  /** `hours` before today started, i.e. the day the nightly audit looks at. */
  const yesterday = (hours: number) => new Date(todayStart.getTime() - hours * HOUR);
  const breach = (agent: AgentKey, at: Date) => ({
    at,
    type: "SLA_BREACH" as const,
    by: "system" as const,
    meta: { agentId: agentIds[agent], slaMinutes: FIRST_CONTACT_SLA_MINUTES, minutesWaiting: FIRST_CONTACT_SLA_MINUTES },
  });

  return [
    // Hot: big case, contacted this morning, close to a decision.
    {
      firstName: "Oliver", lastName: "Harrington", gender: "MALE", age: 58, phone: "+447700900101", country: "GB", countryName: "United Kingdom", lang: "en",
      source: "Web Site", service: "Dental implants", stage: "Negotiation", agent: "emily", createdAt: ago(4 * DAY), urgency: "as_soon_as_possible", hasXray: true,
      plans: [{ status: "SENT", currency: "GBP", discountPercent: 10, createdAt: ago(2 * DAY), teeth: [...implantTeeth(14, 16, 24, 26, 36, 46), ...crownTeeth(15, 25)] }],
      calls: [
        { at: ago(4 * DAY - 8 * MINUTE), status: "ANSWERED", seconds: 410, notes: "Wants fixed teeth before his daughter's wedding." },
        { at: today(2 * HOUR), status: "ANSWERED", seconds: 655, notes: "Happy with the plan. Checking flight dates with his wife." },
      ],
      tasks: [{ title: "Confirm travel dates with Oliver", type: "CALL", dueAt: ahead(2 * DAY) }],
      chat: [
        { at: ago(2 * DAY), from: "agent", body: "Hi Oliver, your treatment plan is ready. Would you like to go through it together?" },
        { at: ago(2 * DAY - 40 * MINUTE), from: "patient", body: "Yes please. Is the hotel included in the price?" },
        { at: ago(2 * DAY - 48 * MINUTE), from: "agent", body: "It is, along with your airport transfers." },
        { at: today(3 * HOUR), from: "patient", body: "Great, my wife and I are looking at flights now." },
      ],
    },
    // Pending: offer out, follow-up scheduled. An earlier version was declined.
    {
      firstName: "Priya", lastName: "Raman", gender: "FEMALE", age: 34, phone: "+447700900112", country: "GB", countryName: "United Kingdom", lang: "en",
      source: "Meta Lead", service: "Veneers", stage: "Offer sent — awaiting decision", agent: "emily", createdAt: ago(6 * DAY), urgency: "1_3_months", hasXray: false,
      plans: [
        { status: "DECLINED", currency: "GBP", discountPercent: 0, createdAt: ago(5 * DAY), teeth: veneerTeeth(...FRONT_TEN) },
        { status: "SENT", currency: "GBP", discountPercent: 10, createdAt: ago(DAY + 3 * HOUR), teeth: veneerTeeth(...FRONT_SIX) },
      ],
      calls: [{ at: ago(6 * DAY - 12 * MINUTE), status: "ANSWERED", seconds: 305, notes: "Interested in the upper front teeth only." }],
      notes: [{ at: ago(DAY + 3 * HOUR), body: "Sent a smaller six-veneer plan after she declined the ten-tooth version." }],
      tasks: [{ title: "Follow up on the revised veneer offer", type: "WHATSAPP", dueAt: ahead(3 * DAY) }],
    },
    // At risk: follow-up overdue, and yesterday's "answered" calls lasted seconds.
    {
      firstName: "Lukas", lastName: "Brandt", gender: "MALE", age: 47, phone: "+491713920011", country: "DE", countryName: "Germany", lang: "de",
      source: "Facebook Ads", service: "Dental implants", stage: "Offer sent — awaiting decision", agent: "marco", createdAt: ago(9 * DAY), urgency: "1_3_months", hasXray: true,
      plans: [{ status: "SENT", currency: "EUR", discountPercent: 5, createdAt: ago(5 * DAY), teeth: [...implantTeeth(35, 36, 45, 46), { fdi: 17, condition: "IMPACTED", procedures: [["EXTRACTION", 1]] }] }],
      calls: [
        { at: ago(9 * DAY - 50 * MINUTE), status: "ANSWERED", seconds: 240, notes: "Has a recent panoramic X-ray." },
        { at: yesterday(7), status: "ANSWERED", seconds: 4 },
        { at: yesterday(6), status: "ANSWERED", seconds: 6 },
      ],
      tasks: [{ title: "Call Lukas about his implant offer", type: "CALL", dueAt: ago(2 * DAY) }],
    },
    // At risk: gone quiet well past the stage's limit. First offer expired.
    {
      firstName: "Claire", lastName: "Fontaine", gender: "FEMALE", age: 41, phone: "+33639980112", country: "FR", countryName: "France", lang: "fr",
      source: "WhatsApp", service: "Crowns", stage: "Negotiation", agent: "marco", createdAt: ago(48 * DAY), urgency: "3_6_months", hasXray: true,
      plans: [
        { status: "EXPIRED", currency: "EUR", discountPercent: 0, createdAt: ago(45 * DAY), teeth: crownTeeth(14, 15, 24, 25) },
        { status: "SENT", currency: "EUR", discountPercent: 15, createdAt: ago(11 * DAY), teeth: crownTeeth(14, 15, 24, 25, 36, 46) },
      ],
      calls: [{ at: ago(11 * DAY), status: "ANSWERED", seconds: 380, notes: "Asked for a better price; new offer sent." }],
    },
    // At risk: handed to Deniz this morning and not contacted. Kept in an
    // ACTIVE stage so the SLA sweep (NEW stages only) doesn't unassign it.
    {
      firstName: "Astrid", lastName: "Lindqvist", gender: "FEMALE", age: 52, phone: "+46701740633", country: "SE", countryName: "Sweden", lang: "en",
      source: "Reference", service: "Dental implants", stage: "Offer sent — awaiting decision", agent: "deniz", createdAt: ago(8 * DAY), assignedAt: today(50 * MINUTE), isRotting: true, hasXray: true,
      plans: [{ status: "SENT", currency: "GBP", discountPercent: 10, createdAt: ago(3 * DAY), teeth: [...implantTeeth(11, 21, 22), { fdi: 12, condition: "PERIODONTAL_DISEASE", procedures: [["EXTRACTION", 1], ["BONE_GRAFT", 1]] }] }],
      events: [breach("deniz", today(35 * MINUTE))],
    },
    // Accepted, but the deposit follow-up slipped. Moved on yesterday with no
    // contact logged, which the nightly audit flags.
    {
      firstName: "Thomas", lastName: "Whitfield", gender: "MALE", age: 63, phone: "+447700900134", country: "GB", countryName: "United Kingdom", lang: "en",
      source: "Web Site", service: "Crowns", stage: "Offer sent — awaiting decision", agent: "deniz", createdAt: ago(12 * DAY), hasXray: true,
      plans: [{ status: "ACCEPTED", currency: "GBP", discountPercent: 10, createdAt: ago(4 * DAY), teeth: [...crownTeeth(16, 26, 37, 47), { fdi: 36, condition: "EXISTING_IMPLANT", procedures: [["CROWN", 2]] }] }],
      calls: [{ at: ago(12 * DAY - 90 * MINUTE), status: "ANSWERED", seconds: 290 }],
      events: [{ at: yesterday(5), type: "STAGE_CHANGE", toStage: "Offer sent — awaiting decision" }],
      tasks: [{ title: "Collect deposit from Thomas", type: "CALL", dueAt: ago(DAY) }],
    },
    // Won: deposit paid, travel and surgery booked (see `seedTrip`).
    {
      firstName: "Niamh", lastName: "Gallagher", gender: "FEMALE", age: 45, phone: "+353209101234", country: "IE", countryName: "Ireland", lang: "en",
      source: "Reference", service: "Dental implants", stage: "Confirmed patient", agent: "emily", createdAt: ago(20 * DAY), depositReceivedAt: ago(5 * DAY), hasXray: true,
      plans: [{ status: "ACCEPTED", currency: "EUR", discountPercent: 10, createdAt: ago(14 * DAY), teeth: [...implantTeeth(15, 25), ...veneerTeeth(...FRONT_SIX)] }],
      calls: [
        { at: ago(20 * DAY - 6 * MINUTE), status: "ANSWERED", seconds: 520 },
        { at: ago(5 * DAY), status: "ANSWERED", seconds: 340, notes: "Deposit received. Booking her transfers." },
      ],
    },
    // Rescued: the owner moved her from Marco to Emily, who called right away.
    {
      firstName: "Hannah", lastName: "Weiss", gender: "FEMALE", age: 38, phone: "+4917604069012", country: "DE", countryName: "Germany", lang: "de",
      source: "Meta Lead", service: "Veneers", stage: "Negotiation", agent: "emily", createdAt: ago(16 * DAY), assignedAt: ago(DAY + 2 * HOUR), hasXray: false,
      plans: [{ status: "SENT", currency: "EUR", discountPercent: 10, createdAt: ago(10 * DAY), teeth: veneerTeeth(14, ...FRONT_SIX, 24) }],
      calls: [{ at: ago(DAY + 110 * MINUTE), status: "ANSWERED", seconds: 480, notes: "Relieved to hear from us. Wants to book for next month." }],
      events: [
        {
          at: ago(DAY + 2 * HOUR), type: "AUTO_REASSIGNED", by: "owner", body: "Rescued by the owner and reassigned to Emily Carter.",
          meta: { fromAgentId: agentIds.marco, toAgentId: agentIds.emily, reason: "owner_rescue", neglect: "stale" },
        },
      ],
      tasks: [{ title: "Send Hannah available dates for next month", type: "EMAIL", dueAt: ahead(2 * DAY) }],
      chat: [
        { at: ago(DAY + 100 * MINUTE), from: "agent", body: "Lovely speaking with you, Hannah. I'll send some dates over shortly." },
        { at: ago(DAY + 90 * MINUTE), from: "patient", body: "Thank you Emily! Any week next month works for me." },
      ],
    },
    // New today, waiting in the unassigned pool.
    {
      firstName: "Jonas", lastName: "Keller", gender: "MALE", age: 29, phone: "+4917604069034", country: "DE", countryName: "Germany", lang: "de",
      source: "Meta Lead", service: "Teeth whitening", stage: "New", agent: null, createdAt: today(25 * MINUTE), urgency: "just_researching", hasXray: false,
      plans: [],
    },
    // New today, already called once; offer still being drafted.
    {
      firstName: "Grace", lastName: "Adeyemi", gender: "FEMALE", age: 50, phone: "+447700900156", country: "GB", countryName: "United Kingdom", lang: "en",
      source: "Web Site", service: "Crowns", stage: "Treatment & price planning", agent: "emily", createdAt: today(5 * HOUR), urgency: "as_soon_as_possible", hasXray: true,
      plans: [{ status: "DRAFT", currency: "GBP", discountPercent: 0, createdAt: today(3 * HOUR), teeth: [...crownTeeth(35, 45), { fdi: 24, condition: "DECAYED", procedures: [["FILLING", 1]] }] }],
      calls: [{ at: today(5 * HOUR - 7 * MINUTE), status: "ANSWERED", seconds: 365, notes: "Sending her X-ray this afternoon." }],
      tasks: [{ title: "Finish Grace's treatment plan", type: "GENERIC", dueAt: ahead(DAY) }],
    },
  ];
}

/** Deletes everything in the demo clinic except the clinic row and the demo
 * login. Children before parents, for relations that don't cascade. */
async function clearDemoClinic(tx: Tx): Promise<void> {
  const where = { clinicId: DEMO_CLINIC_ID };
  await tx.copilotRun.deleteMany({ where }); // Whatever visitors pasted.
  await tx.auditAlert.deleteMany({ where });
  await tx.appointment.deleteMany({ where });
  await tx.conversation.deleteMany({ where });
  await tx.patientMedia.deleteMany({ where });
  await tx.patientDocument.deleteMany({ where });
  await tx.operation.deleteMany({ where });
  await tx.task.deleteMany({ where });
  await tx.callLog.deleteMany({ where });
  await tx.activity.deleteMany({ where });
  await tx.lead.deleteMany({ where });
  await tx.treatmentPlan.deleteMany({ where });
  await tx.duplicateCandidate.deleteMany({ where });
  await tx.patientMerge.deleteMany({ where });
  await tx.contactConsent.deleteMany({ where });
  await tx.outboundMessage.deleteMany({ where });
  await tx.patient.deleteMany({ where });
  await tx.importBatch.deleteMany({ where });
  await tx.ingestedLead.deleteMany({ where });
  await tx.adAccount.deleteMany({ where });
  await tx.adSpendDaily.deleteMany({ where });
  await tx.attributionDaily.deleteMany({ where });
  await tx.workingHours.deleteMany({ where });
  await tx.closure.deleteMany({ where });
  await tx.resource.deleteMany({ where });
  await tx.messageTemplate.deleteMany({ where });
  await tx.medicalQuestion.deleteMany({ where });
  await tx.service.deleteMany({ where });
  await tx.catalogItem.deleteMany({ where });
  await tx.tag.deleteMany({ where });
  await tx.doctor.deleteMany({ where });
  await tx.hospital.deleteMany({ where });
  await tx.hotel.deleteMany({ where });
  await tx.bankAccount.deleteMany({ where });
  await tx.countrySetting.deleteMany({ where });
  await tx.apiKey.deleteMany({ where });
  await tx.stage.deleteMany({ where });
  await tx.source.deleteMany({ where });
  await tx.user.deleteMany({ where: { ...where, NOT: { email: DEMO_EMAIL } } });
  await tx.team.deleteMany({ where });
  await tx.auditLog.deleteMany({ where });
}

/** The clinic row and its one login. Kept across runs (upserted), so an
 * open demo session survives a reset. Returns the owner's id. */
async function upsertClinicAndOwner(tx: Tx, passwordHash: string): Promise<string> {
  const clinic = {
    name: "Aurora Dental Studio (Demo)",
    timezone: TIMEZONE,
    brandColor: null,
    logoUrl: null,
    agentName: "Treatment Coordinator",
    doctorName: "Dr. Selin Aydemir",
  };
  await tx.clinic.upsert({
    where: { id: DEMO_CLINIC_ID },
    update: clinic,
    create: { id: DEMO_CLINIC_ID, slug: DEMO_CLINIC_ID, ...clinic },
  });

  const existing = await tx.user.findUnique({ where: { email: DEMO_EMAIL }, select: { clinicId: true } });
  if (existing?.clinicId && existing.clinicId !== DEMO_CLINIC_ID) {
    throw new Error(`${DEMO_EMAIL} already belongs to another clinic. Nothing was changed.`);
  }
  const owner = { name: "Demo Owner", password: passwordHash, role: "ADMIN" as const, isDoctor: false, viewAllLeads: true, clinicId: DEMO_CLINIC_ID };
  const { id } = await tx.user.upsert({ where: { email: DEMO_EMAIL }, update: owner, create: { email: DEMO_EMAIL, ...owner }, select: { id: true } });
  return id;
}

interface Reference {
  ownerId: string;
  agentIds: Record<AgentKey, string>;
  stageIds: Map<string, string>;
  sourceIds: Map<string, string>;
  serviceIds: Map<string, string>;
  teamIds: Map<string, string>;
  doctorId: string;
  hospitalId: string;
  hotelId: string;
  doctorResourceId: string;
}

function lookup(ids: Map<string, string>, name: string): string {
  const id = ids.get(name);
  if (!id) throw new Error(`Demo seed: no reference row named "${name}"`);
  return id;
}

async function seedReferenceData(tx: Tx, ownerId: string): Promise<Reference> {
  const clinicId = DEMO_CLINIC_ID;
  await seedCrm(clinicId, tx);
  const byName = (rows: { id: string; name: string }[]) => new Map(rows.map((row) => [row.name, row.id]));
  const teamIds = byName(await tx.team.findMany({ where: { clinicId } }));
  const stageIds = byName(await tx.stage.findMany({ where: { clinicId } }));
  const sourceIds = byName(await tx.source.findMany({ where: { clinicId } }));

  // Agents have no password, so the owner is the clinic's only login.
  const createAgent = async (key: AgentKey) => {
    const { name, email, team } = AGENTS[key];
    const teamId = lookup(teamIds, team);
    const agent = await tx.user.create({ data: { clinicId, name, email, role: "AGENT", teamId, teams: { connect: { id: teamId } } } });
    return agent.id;
  };
  const agentIds = { emily: await createAgent("emily"), marco: await createAgent("marco"), deniz: await createAgent("deniz") };

  const catalog: { name: string; visualType: PricedProcedure }[] = [
    { name: "Titanium implant", visualType: "IMPLANT" },
    { name: "Zirconia crown", visualType: "CROWN" },
    { name: "E.max veneer", visualType: "VENEER" },
    { name: "Root canal treatment", visualType: "ROOT_CANAL" },
    { name: "Bone graft", visualType: "BONE_GRAFT" },
  ];
  await tx.catalogItem.createMany({ data: catalog.map((item) => ({ clinicId, ...item, currency: "GBP", priceMinor: PRICES[item.visualType] })) });

  const services = [
    { nameEn: "Dental implants", nameTr: "Diş implantı" },
    { nameEn: "Veneers", nameTr: "Lamina kaplama" },
    { nameEn: "Crowns", nameTr: "Kron kaplama" },
    { nameEn: "Teeth whitening", nameTr: "Diş beyazlatma" },
  ];
  const serviceIds = new Map<string, string>();
  for (const [sortOrder, service] of services.entries()) {
    const { id } = await tx.service.create({ data: { clinicId, sortOrder, ...service } });
    serviceIds.set(service.nameEn, id);
  }

  const doctor = await tx.doctor.create({ data: { clinicId, fullName: "Selin Aydemir", title: "Dr.", specialty: "Implantology" } });
  const hospital = await tx.hospital.create({ data: { clinicId, name: "Aurora Dental Studio", city: "Istanbul" } });
  const hotel = await tx.hotel.create({ data: { clinicId, name: "Bosphorus Garden Hotel (Demo)", stars: 4, city: "Istanbul" } });
  const resource = await tx.resource.create({ data: { clinicId, kind: "DOCTOR", name: "Dr. Selin Aydemir", doctorId: doctor.id, hospitalId: hospital.id } });
  await tx.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6].map((weekday) => ({ clinicId, weekday, startMin: 9 * 60, endMin: 18 * 60 })) });

  return { ownerId, agentIds, stageIds, sourceIds, serviceIds, teamIds, doctorId: doctor.id, hospitalId: hospital.id, hotelId: hotel.id, doctorResourceId: resource.id };
}

async function createPlan(tx: Tx, ref: Reference, patient: { id: string; name: string }, userId: string, plan: PlanSeed): Promise<string> {
  const pricing = calculatePricing({
    currency: plan.currency,
    headlineDiscountPercent: plan.discountPercent,
    teeth: plan.teeth.map((tooth) => ({
      fdiNumber: tooth.fdi,
      conditions: [tooth.condition],
      procedures: tooth.procedures.map(([procedureType, visitNumber]) => ({ id: "", procedureType, visitNumber, quantity: 1, unitPriceMinor: PRICES[procedureType] })),
    })),
  });
  const visitCount = plan.teeth.some((tooth) => tooth.procedures.some(([, visit]) => visit === 2)) ? 2 : 1;

  const created = await tx.treatmentPlan.create({
    data: {
      clinicId: DEMO_CLINIC_ID,
      patientId: patient.id,
      userId,
      doctorId: ref.doctorId,
      hospitalId: ref.hospitalId,
      title: `${patient.name} — Treatment Plan`,
      status: plan.status,
      currency: pricing.currency,
      subtotalMinor: pricing.subtotalMinor,
      headlineDiscountMinor: pricing.headlineDiscountMinor,
      effectiveDiscountMinor: pricing.effectiveDiscountMinor,
      totalMinor: pricing.totalMinor,
      validUntil: new Date(plan.createdAt.getTime() + 30 * DAY),
      createdAt: plan.createdAt,
      updatedAt: plan.createdAt,
      visits: { create: Array.from({ length: visitCount }, (_, i) => ({ visitNumber: i + 1, label: `Visit ${i + 1}` })) },
      planTeeth: { create: plan.teeth.map((tooth) => ({ fdiNumber: tooth.fdi, condition: tooth.condition })) },
    },
    include: { visits: true, planTeeth: true },
  });

  const visitIds = new Map(created.visits.map((visit) => [visit.visitNumber, visit.id]));
  const toothIds = new Map(created.planTeeth.map((tooth) => [tooth.fdiNumber, tooth.id]));
  await tx.toothProcedure.createMany({
    data: plan.teeth.flatMap((tooth) =>
      tooth.procedures.map(([procedureType, visit]) => ({
        planToothId: toothIds.get(tooth.fdi)!,
        treatmentVisitId: visitIds.get(visit)!,
        procedureType,
        unitPriceMinor: PRICES[procedureType],
      })),
    ),
  });
  return created.id;
}

/** One lead with its patient, offers, calls, timeline, tasks and chat. */
async function createLead(tx: Tx, ref: Reference, seed: LeadSeed, index: number): Promise<{ patientId: string; planId: string | null }> {
  const clinicId = DEMO_CLINIC_ID;
  const agentId = seed.agent ? ref.agentIds[seed.agent] : null;
  const userId = agentId ?? ref.ownerId;
  const name = `${seed.firstName} ${seed.lastName}`;
  const email = `${seed.firstName}.${seed.lastName}@example.com`.toLowerCase();
  const calls = seed.calls ?? [];
  const notes = seed.notes ?? [];
  const chat = seed.chat ?? [];

  const contactTimes = [...calls.map((c) => c.at), ...notes.map((n) => n.at), ...chat.filter((m) => m.from === "agent").map((m) => m.at)];
  const latest = (dates: Date[]) => (dates.length > 0 ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null);
  const earliest = (dates: Date[]) => (dates.length > 0 ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null);
  const sentPlans = seed.plans.filter((plan) => plan.status !== "DRAFT");

  const contact = { phoneRaw: seed.phone, phoneE164: seed.phone, email, gender: seed.gender, contactLang: seed.lang, createdAt: seed.createdAt };
  const patient = await tx.patient.create({
    data: {
      clinicId,
      ...contact,
      firstName: seed.firstName,
      lastName: seed.lastName,
      phone: seed.phone,
      age: seed.age,
      caseId: `CAS-DEMO-${String(index + 1).padStart(3, "0")}`,
      countryCode: seed.country,
      countryOfResidence: seed.countryName,
      completeness: calculateCompleteness(
        { firstName: seed.firstName, lastName: seed.lastName, email, phoneE164: seed.phone, phoneInvalid: false, birthDate: null, countryCode: seed.country, passportNo: null },
        false,
      ),
    },
  });

  const assignedAt = agentId ? (seed.assignedAt ?? seed.createdAt) : null;
  const lead = await tx.lead.create({
    data: {
      clinicId,
      ...contact,
      patientId: patient.id,
      fullName: name,
      phoneCountry: seed.country,
      country: seed.country,
      stageId: lookup(ref.stageIds, seed.stage),
      sourceId: lookup(ref.sourceIds, seed.source),
      teamId: seed.agent ? lookup(ref.teamIds, AGENTS[seed.agent].team) : null,
      assignedToId: agentId,
      assignedAt,
      isRotting: seed.isRotting ?? false,
      lastTouchedAt: latest(contactTimes),
      firstContactAt: earliest(contactTimes),
      lastActivityAt: latest([seed.createdAt, ...contactTimes, ...chat.map((m) => m.at), ...(seed.events ?? []).map((e) => e.at)]),
      touchCount: contactTimes.length,
      planAssignedAt: seed.plans[0]?.createdAt,
      offerSentAt: sentPlans[0]?.createdAt,
      depositReceivedAt: seed.depositReceivedAt,
      treatmentInterest: seed.service,
      urgency: seed.urgency,
      hasXray: seed.hasXray,
      services: { create: { serviceId: lookup(ref.serviceIds, seed.service) } },
    },
  });

  let planId: string | null = null;
  for (const plan of seed.plans) planId = await createPlan(tx, ref, { id: patient.id, name }, userId, plan);

  const base = { clinicId, leadId: lead.id };
  const actorId = (by: AgentKey | "owner" | "system" | undefined) =>
    by === "owner" ? ref.ownerId : by === "system" ? SYSTEM_ACTOR_ID : by ? ref.agentIds[by] : userId;
  const activities: Prisma.ActivityCreateManyInput[] = [
    { ...base, userId: ref.ownerId, type: "STAGE_CHANGE", body: "Lead created", createdAt: seed.createdAt },
    ...sentPlans.map((plan) => ({ ...base, userId, type: "OFFER_SENT" as const, createdAt: plan.createdAt })),
    ...notes.map((note) => ({ ...base, userId, type: "NOTE" as const, body: note.body, createdAt: note.at })),
    ...(seed.events ?? []).map(({ at, type, by, body, meta, toStage }) => ({
      ...base,
      userId: actorId(by),
      type,
      body,
      meta: toStage ? { ...meta, toStageId: lookup(ref.stageIds, toStage) } : meta,
      createdAt: at,
    })),
  ];
  for (const call of calls) {
    const log = await tx.callLog.create({
      data: { ...base, agentId: userId, direction: "OUTBOUND", status: call.status, durationSeconds: call.seconds, notes: call.notes, calledAt: call.at, createdAt: call.at },
    });
    activities.push({
      ...base,
      userId,
      type: "CALL",
      body: call.notes,
      meta: { callLogId: log.id, direction: "OUTBOUND", status: call.status, durationSeconds: call.seconds },
      createdAt: call.at,
    });
  }
  await tx.activity.createMany({ data: activities });

  if (seed.tasks) {
    await tx.task.createMany({ data: seed.tasks.map((task) => ({ ...base, ...task, assignedToId: agentId, createdById: userId })) });
  }

  if (chat.length > 0) {
    await tx.conversation.create({
      data: {
        ...base,
        externalId: `demo-chat-${index + 1}`,
        contactPhone: seed.phone,
        patientId: patient.id,
        agentId,
        lastMessageAt: latest(chat.map((m) => m.at)),
        messageCount: chat.length,
        messages: {
          create: chat.map((message, i) => ({
            clinicId,
            externalId: `demo-chat-${index + 1}-${i + 1}`,
            direction: message.from === "agent" ? ("OUTBOUND" as const) : ("INBOUND" as const),
            authorAgentId: message.from === "agent" ? agentId : null,
            body: message.body,
            sentAt: message.at,
            raw: { demo: true },
          })),
        },
      },
    });
  }

  await recomputeNextActionDueAt(tx, lead.id);
  return { patientId: patient.id, planId };
}

/** The confirmed patient's trip: flights, transfer, hotel, two appointments. */
async function seedTrip(tx: Tx, ref: Reference, patientId: string, planId: string, todayStart: Date): Promise<void> {
  /** Clinic-local hour, `days` from today. */
  const at = (days: number, hour: number) => new Date(todayStart.getTime() + days * DAY + hour * HOUR);
  await tx.operation.create({
    data: {
      clinicId: DEMO_CLINIC_ID,
      patientId,
      treatmentPlanId: planId,
      status: "CONFIRMED",
      hotelId: ref.hotelId,
      roomType: "Double",
      createdById: ref.agentIds.emily,
      flights: {
        create: [
          { direction: "ARRIVAL", flightNumber: "XX101", airline: "Demo Air", scheduledAt: at(6, 14), airportTz: TIMEZONE, airportCode: "IST" },
          { direction: "DEPARTURE", flightNumber: "XX102", airline: "Demo Air", scheduledAt: at(12, 17), airportTz: TIMEZONE, airportCode: "IST" },
        ],
      },
      transfers: { create: [{ type: "AIRPORT_PICKUP", scheduledAt: at(6, 15), timezone: TIMEZONE, driverName: "Demo Driver" }] },
    },
  });

  const appointments = [
    { title: "Consultation and scan", startsAt: at(7, 10), endsAt: at(7, 11) },
    { title: "Implant placement", startsAt: at(8, 10), endsAt: at(8, 13) },
  ];
  for (const { title, startsAt, endsAt } of appointments) {
    await tx.appointment.create({
      data: {
        clinicId: DEMO_CLINIC_ID,
        patientId,
        planId,
        hospitalId: ref.hospitalId,
        title,
        startsAt,
        endsAt,
        status: "CONFIRMED",
        createdById: ref.agentIds.emily,
        resources: { create: { resourceId: ref.doctorResourceId, startsAt, endsAt } },
      },
    });
  }
}

async function main(): Promise<void> {
  const target = new URL(process.env.DATABASE_URL!);
  console.log(`Resetting the demo clinic on ${target.hostname}${target.pathname}`);

  const now = new Date();
  const { start: todayStart } = getClinicTodayBoundaries(TIMEZONE, now);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const leadCount = await prisma.$transaction(
    async (tx) => {
      const ownerId = await upsertClinicAndOwner(tx, passwordHash);
      await clearDemoClinic(tx);
      const ref = await seedReferenceData(tx, ownerId);
      const leads = buildLeads(now, todayStart, ref.agentIds);
      for (const [index, seed] of leads.entries()) {
        const { patientId, planId } = await createLead(tx, ref, seed, index);
        if (seed.depositReceivedAt && planId) await seedTrip(tx, ref, patientId, planId, todayStart);
      }
      return leads.length;
    },
    { maxWait: 30_000, timeout: TX_TIMEOUT_MS },
  );

  // "Things to check" comes from the real nightly audit, not made-up rows.
  const audit = await runClinicAudit({ id: DEMO_CLINIC_ID, timezone: TIMEZONE }, now);

  const [board, money] = await Promise.all([getOwnerBoard(DEMO_CLINIC_ID, now), getMoneyOnTable(DEMO_CLINIC_ID, now)]);
  console.log(`Seeded ${leadCount} patients and ${audit.created} audit alerts.`);
  console.log(`Owner board: ${board.newToday} new today, ${board.agents.map((agent) => `${agent.name} ${agent.light}`).join(", ")}`);
  console.log(`Money on the table: ${money.leadCount} neglected leads, ${money.rescuableCount} can be rescued by ${money.rescuer?.name ?? "nobody"}`);
  console.log(`Sign in as ${DEMO_EMAIL}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err: unknown) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
