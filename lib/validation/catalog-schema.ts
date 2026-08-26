import { z } from "zod";
import { VISUAL_TYPE_VALUES } from "@/lib/catalog-visual-types";

export const createCatalogItemSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  priceMinor: z.number().int().nonnegative("Price must be a non-negative amount"),
  currency: z.string().trim().optional(),
  // `VISUAL_TYPE_VALUES` is typed `readonly string[]`, not the string-
  // literal tuple `z.enum()` needs — `.refine` avoids fighting that, and
  // matches the same pattern `offer-schema.ts` already uses for
  // `fdiNumber`'s `isValidFdiNumber` check.
  visualType: z.string().refine((value) => VISUAL_TYPE_VALUES.includes(value), {
    message: "Invalid visual type",
  }),
});
