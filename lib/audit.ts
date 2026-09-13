import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Kept as string unions (not the Prisma `AuditLog.action`/`entityType`
 * columns' own type, since those are plain `String` in the schema — see
 * prisma/schema.prisma for why) so every call site is still constrained to
 * one consistent vocabulary at the TypeScript level. */
export type AuditAction = "CREATE" | "UPDATE" | "SOFT_DELETE" | "EXPORT_PDF" | "EXPORT_DATA";
export type AuditEntityType = "TREATMENT_PLAN" | "CATALOG_ITEM" | "CLINIC_SETTINGS" | "CLINIC";

export interface LogAuditEventInput {
  userId: string;
  clinicId: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  details?: Record<string, unknown>;
}

/**
 * Best-effort: failures are logged to the server console, never thrown.
 * The action this accompanies (saving a plan, deleting one, exporting a
 * PDF) has already succeeded by the time this is called — an audit-log
 * write hiccup (a transient DB blip, say) shouldn't turn a real, completed
 * action into a user-facing 500, and it shouldn't roll one back either.
 * Called after its triggering action, not inside the same transaction, for
 * the same reason: the log recording the action and the action itself are
 * allowed to succeed or fail independently.
 */
export async function logAuditEvent(input: LogAuditEventInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId,
        clinicId: input.clinicId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        // `AuditLog.details` (prisma/schema.prisma) is a native Postgres
        // `Json` column — Prisma's own generated input type for it
        // (`Prisma.InputJsonValue`) is a recursive JSON-value union, not
        // the looser `Record<string, unknown>` this function accepts for
        // caller ergonomics (every call site just wants to pass a plain
        // object), so the cast happens once, here, rather than pushing it
        // onto every caller.
        details: input.details as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    console.error("Failed to write audit log entry", { input, err });
  }
}
