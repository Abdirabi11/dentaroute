import { prisma } from "@/lib/db";

export interface FixtureClinic {
  /** Fixed, so a crashed run's leftovers are replaced by the next one. */
  id: `fixture-${string}`;
  name: string;
  /** Each becomes a Service linked to a CatalogItem carrying the price. */
  services: { nameEn: string; nameTr?: string; nameAr?: string; priceMinor: number; visualType: string }[];
  faqs: { question: string; answer: string }[];
}

/** Deletes the fixture clinic if present. Chunks and FAQs cascade with it. */
export async function deleteFixtureClinic(fixture: FixtureClinic): Promise<void> {
  const where = { clinicId: fixture.id };
  await prisma.$transaction([
    prisma.service.deleteMany({ where }),
    prisma.catalogItem.deleteMany({ where }),
    prisma.clinic.deleteMany({ where: { id: fixture.id } }),
  ]);
}

/** Creates the clinic from scratch. Does not index it. */
export async function seedFixtureClinic(fixture: FixtureClinic): Promise<void> {
  await deleteFixtureClinic(fixture);
  await prisma.clinic.create({
    data: {
      id: fixture.id,
      slug: fixture.id,
      name: fixture.name,
      clinicFaqs: { create: fixture.faqs.map((faq, sortOrder) => ({ ...faq, sortOrder })) },
    },
  });
  for (const [sortOrder, { nameEn, nameTr, nameAr, priceMinor, visualType }] of fixture.services.entries()) {
    const item = await prisma.catalogItem.create({ data: { clinicId: fixture.id, name: nameEn, priceMinor, visualType, currency: "GBP" } });
    await prisma.service.create({ data: { clinicId: fixture.id, nameEn, nameTr, nameAr, sortOrder, catalogItemId: item.id } });
  }
}
