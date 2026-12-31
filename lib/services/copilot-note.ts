import type { Prisma } from "@prisma/client";

/**
 * Applying copilot fields to a lead is logged as a NOTE that starts with this
 * and carries `meta.origin: "copilot"`; the timeline translates it from the
 * meta. It is record keeping, not contact with the patient.
 */
export const COPILOT_NOTE_PREFIX = "AI copilot: ";
export const COPILOT_ORIGIN = "copilot";

/** For queries that treat a NOTE as an agent's contact or own words. The
 * null case is spelled out because SQL's NOT LIKE drops null bodies. */
export const NOT_COPILOT_NOTE: Prisma.ActivityWhereInput = {
  OR: [{ body: null }, { NOT: { body: { startsWith: COPILOT_NOTE_PREFIX } } }],
};
