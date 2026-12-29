/**
 * Placeholder contact details printed on every exported offer. All of them
 * are fictional: `.example` is a reserved domain, and the phone number is in
 * a range Ofcom reserves for drama use. Replace with per-clinic values once
 * `Clinic` has columns for them (prisma/schema.prisma has none today).
 */
export const CLINIC_CONTACT = {
  website: "www.clinic.example",
  phone: "+44 20 7946 0123",
  email: "info@clinic.example",
  instagram: "@clinic.example",
} as const;
