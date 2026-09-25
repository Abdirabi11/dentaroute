/* -------------------------------------------------------------------------
 * Task 3.3a — the ingestion adapter interface. Reproduced exactly from
 * plan-phase3.md §3.3: a generic pipeline with Meta as the first adapter
 * (lib/ingestion/meta-adapter.ts), so Google Ads, TikTok and the clinic's
 * own web forms can reuse this same shape later.
 * ---------------------------------------------------------------------- */

export interface LeadIngestionAdapter {
  readonly channel: string; // "meta" | "google" | "tiktok" | "webform"
  /** Verify the webhook signature. Never trust an unsigned payload. */
  verify(req: Request): Promise<boolean>;
  /** Extract idempotency keys fast, before any external fetch. */
  extract(payload: unknown): { externalId: string; accountRef: string }[];
  /** Fetch full detail from the provider. Runs in a background job. */
  hydrate(externalId: string, accountRef: string): Promise<NormalizedLead>;
}

export interface NormalizedLead {
  externalId: string;
  fullName?: string;
  phoneRaw?: string;
  email?: string;
  countryCode?: string;
  attribution: {
    channel: string;
    platform?: string; // "fb" | "ig"
    campaignId?: string;
    campaignName?: string;
    adsetId?: string;
    adsetName?: string;
    adId?: string;
    adName?: string;
    formId?: string;
    formName?: string;
    isOrganic?: boolean;
    /** Task 4.5 — offline-conversion join key (gclid / ttclid / ctwa_clid). */
    clickId?: string;
    clickIdKind?: "gclid" | "ttclid" | "ctwa_clid";
  };
  answers: { key: string; value: string }[];
  submittedAt: Date;
  raw: unknown;
}
