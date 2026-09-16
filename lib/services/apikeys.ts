import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";

const KEY_PREFIX = "sk_live_";
const SECRET_BYTES = 16; // -> 32 hex characters, matching the task's own "32 random hex chars" spec
const PREFIX_VISIBLE_CHARS = 6; // e.g. "sk_live_1a2b3c" — matches the task's own example
const BCRYPT_ROUNDS = 10; // same cost factor lib/auth.ts/app/actions/users.ts already use for passwords

/** Never includes `keyHash` — the bcrypt hash of a live credential has no
 * reason to ever reach the client, same reasoning `app/actions/users.ts`'s
 * `getUsers()` already applies to `password`. */
export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface CreatedApiKey {
  apiKey: ApiKeySummary;
  /** The full raw secret — returned only here, at creation time. Only its
   * bcrypt hash (`keyHash`) is ever persisted; this value is never stored
   * and never retrievable again afterward, which is the actual data-layer
   * guarantee behind the UI's "you will not be able to see it again". */
  rawKey: string;
}

const SAFE_SELECT = {
  id: true,
  name: true,
  keyPrefix: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
} as const;

export function getApiKeys(clinicId: string): Promise<ApiKeySummary[]> {
  return prisma.apiKey.findMany({ where: { clinicId }, orderBy: { createdAt: "desc" }, select: SAFE_SELECT });
}

export async function createApiKey(clinicId: string, adminUserId: string, name: string): Promise<CreatedApiKey> {
  const secret = randomBytes(SECRET_BYTES).toString("hex");
  const rawKey = `${KEY_PREFIX}${secret}`;
  const keyPrefix = `${KEY_PREFIX}${secret.slice(0, PREFIX_VISIBLE_CHARS)}`;
  const keyHash = await bcrypt.hash(rawKey, BCRYPT_ROUNDS);

  const apiKey = await prisma.apiKey.create({
    data: { clinicId, name, keyHash, keyPrefix, createdById: adminUserId },
    select: SAFE_SELECT,
  });

  return { apiKey, rawKey };
}

/** Never a real delete — sets `revokedAt` only, same soft-archive
 * convention every other definition in this app uses. Refuses a key that's
 * already revoked (rather than silently no-op'ing), so a double-click or a
 * replayed request can't quietly reset `revokedAt` to a later time. */
export async function revokeApiKey(clinicId: string, id: string): Promise<ApiKeySummary> {
  const existing = await prisma.apiKey.findUnique({ where: { id }, select: { clinicId: true, revokedAt: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("API key not found");
  if (existing.revokedAt) throw new Error("This API key is already revoked");

  return prisma.apiKey.update({ where: { id }, data: { revokedAt: new Date() }, select: SAFE_SELECT });
}
