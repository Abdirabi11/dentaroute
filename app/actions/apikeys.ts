"use server";

import { revalidatePath } from "next/cache";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { createApiKeySchema, revokeApiKeySchema } from "@/lib/validation/crm";
import {
  createApiKey as createApiKeyService,
  getApiKeys as getApiKeysService,
  revokeApiKey as revokeApiKeyService,
  type ApiKeySummary,
} from "@/lib/services/apikeys";

/** ISO-string row shape for the client — this codebase never returns a raw
 * `Date` from a Server Action (see app/actions/treatments.ts's own SAAS-07
 * note), so every timestamp is converted here, once. */
export interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

function toRow(apiKey: ApiKeySummary): ApiKeyRow {
  return {
    id: apiKey.id,
    name: apiKey.name,
    keyPrefix: apiKey.keyPrefix,
    createdAt: apiKey.createdAt.toISOString(),
    lastUsedAt: apiKey.lastUsedAt ? apiKey.lastUsedAt.toISOString() : null,
    expiresAt: apiKey.expiresAt ? apiKey.expiresAt.toISOString() : null,
    revokedAt: apiKey.revokedAt ? apiKey.revokedAt.toISOString() : null,
  };
}

/**
 * ADMIN-only — same defense-in-depth as app/actions/definitions.ts's
 * Service/Doctor/Hospital reads (see that file's own note): every read and
 * write here calls `requireAdminUser()` independently, not just the
 * mutations, so a non-admin hitting the URL directly still gets a clean
 * "Forbidden" rather than a read-only view of live API key metadata.
 */
export async function getApiKeys(): Promise<ApiKeyRow[]> {
  const sessionUser = await requireAdminUser();
  const apiKeys = await getApiKeysService(sessionUser.clinicId);
  return apiKeys.map(toRow);
}

/** Returns the raw key alongside the row — the one and only time it's ever
 * sent anywhere. `createApiKeySchema` only validates `name`; the secret
 * itself is generated server-side in lib/services/apikeys.ts, never
 * client-supplied. */
export const createApiKey = createSafeAction(createApiKeySchema, requireAdminUser, async ({ name }, user) => {
  const { apiKey, rawKey } = await createApiKeyService(user.clinicId, user.id, name);
  revalidatePath("/definitions/api-keys");
  return { apiKey: toRow(apiKey), rawKey };
});

export const revokeApiKey = createSafeAction(revokeApiKeySchema, requireAdminUser, async ({ id }, user) => {
  const apiKey = await revokeApiKeyService(user.clinicId, id);
  revalidatePath("/definitions/api-keys");
  return { id: apiKey.id };
});
