import type { ZodType } from "zod";
import type { SessionUser } from "@/lib/session";

// `fieldErrors` values are `string[] | undefined`, not always `string[]` —
// matching Zod's own `flatten().fieldErrors` shape exactly (a mapped type
// over the input's keys, each optional) rather than fighting it with a cast.
export type SafeActionResult<TOutput> =
  | { data: TOutput }
  | { error: string; fieldErrors?: Record<string, string[] | undefined> };

/**
 * Wraps a Server Action's business logic so that neither a malformed
 * payload nor an unauthenticated/unauthorized caller ever reaches
 * `handler` — this is the fix for exactly the risk raised in the safe-
 * action review: a TypeScript parameter type is erased at compile time,
 * so nothing stops a request crafted outside this app's own UI (devtools,
 * a proxy, a replayed request) from calling a Server Action's real HTTP
 * endpoint with a payload that satisfies none of it.
 *
 * `authFn` runs *before* `schema.safeParse` — cheaper to reject a
 * malformed payload than to run it, but confirming the caller is allowed
 * to attempt this action at all is the more fundamental gate, and running
 * it first means a fully unauthenticated prober never learns which fields
 * of a payload it can't call anyway would have been wrong.
 *
 * Deliberately narrow: this only covers "who can call this action at all"
 * (`requireSessionUser`/`requireAdminUser`, lib/session.ts) and "is the
 * payload shaped correctly." Entity-level ownership checks — does *this*
 * caller own *this specific* treatment plan/user by id — can't live here:
 * they need the parsed input's id, and differ per entity, so they stay
 * inside each `handler`, same as `assertCanAccessPlan` already did before
 * this wrapper existed.
 *
 * Returns a discriminated result instead of throwing, so a validation or
 * business-logic failure is normal control flow for the caller (check
 * `"error" in result`), not an exception every call site has to guess
 * whether to catch. An actually unexpected exception from `authFn` or
 * `handler` is still caught here and folded into the same `{ error }`
 * shape, so a UI call site never needs its own `try/catch` either way.
 */
export function createSafeAction<TInput, TOutput>(
  schema: ZodType<TInput>,
  authFn: () => Promise<SessionUser>,
  handler: (input: TInput, user: SessionUser) => Promise<TOutput>,
) {
  return async (rawInput: TInput): Promise<SafeActionResult<TOutput>> => {
    try {
      const user = await authFn();

      const parsed = schema.safeParse(rawInput);
      if (!parsed.success) {
        return { error: "Invalid input", fieldErrors: parsed.error.flatten().fieldErrors };
      }

      const data = await handler(parsed.data, user);
      return { data };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Something went wrong" };
    }
  };
}
