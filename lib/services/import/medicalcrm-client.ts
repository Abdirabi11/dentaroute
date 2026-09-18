/**
 * Task 20 — MedicalCRM HTTP client. Every network call here is MOCKED:
 * `fetchLeads`/`fetchPatients` return hardcoded pages instead of issuing a
 * real request, exactly as the task calls for. The retry/backoff wrapper is
 * still real code, not a stub — when a genuine `fetch` call replaces the
 * mock page-slicers below, it starts honoring retries and `Retry-After`
 * immediately, with no importer-side changes needed.
 */

/** Scoped to this module rather than lib/env.ts's app-wide fail-fast
 * checks, same reasoning as lib/s3.ts's own `requireEnv` — most of the app
 * doesn't touch MedicalCRM import, so failing at arbitrary unrelated
 * module-load time would be worse than failing here, only when an import
 * actually starts. */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for MedicalCRM import.`);
  }
  return value;
}

export interface MedicalCrmLead {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

export interface MedicalCrmPatient {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

/** Thrown by a real fetch when MedicalCRM responds 429 with a `Retry-After`
 * header — modeled as a typed error (rather than inspecting a Response
 * object) so the mocked path below can be swapped for a real `fetch` later
 * without changing how `requestWithRetry` decides how long to wait. */
export class MedicalCrmRateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super(`MedicalCRM rate limit — retry after ${retryAfterMs}ms`);
    this.name = "MedicalCrmRateLimitError";
  }
}

const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Realistic MedicalCRM-shaped payloads (snake_case, matching an external
// vendor's own convention rather than this app's camelCase). One row in
// each dataset is deliberately missing its required field (a lead with no
// `phone`, a patient with no name at all) so the importer's ERRORED path
// has real fixture data to exercise, not just a hand-built test case.
const MOCK_LEADS: MedicalCrmLead[] = [
  {
    id: "mc-lead-1001",
    first_name: "Ayşe",
    last_name: "Yılmaz",
    phone: "+905551234567",
    email: "ayse.yilmaz@example.com",
    created_at: "2024-01-10T09:15:00Z",
  },
  {
    id: "mc-lead-1002",
    first_name: "John",
    last_name: "Smith",
    phone: "+447911123456",
    email: null,
    created_at: "2024-01-11T14:30:00Z",
  },
  {
    id: "mc-lead-1003",
    first_name: "Missing",
    last_name: "Phone",
    phone: null,
    email: "missingphone@example.com",
    created_at: "2024-01-12T10:00:00Z",
  },
];

const MOCK_PATIENTS: MedicalCrmPatient[] = [
  {
    id: "mc-patient-2001",
    first_name: "Fatma",
    last_name: "Demir",
    phone: "+905559876543",
    email: "fatma.demir@example.com",
    created_at: "2023-11-05T08:00:00Z",
  },
  {
    id: "mc-patient-2002",
    first_name: "Robert",
    last_name: "Brown",
    phone: "+14155552671",
    email: "robert.brown@example.com",
    created_at: "2023-12-01T11:00:00Z",
  },
  {
    id: "mc-patient-2003",
    first_name: null,
    last_name: null,
    phone: null,
    email: null,
    created_at: "2023-12-15T09:00:00Z",
  },
];

export class MedicalCrmClient {
  private readonly apiKey: string;
  private readonly apiUrl: string;

  constructor() {
    this.apiKey = requireEnv("MEDICALCRM_API_KEY");
    this.apiUrl = requireEnv("MEDICALCRM_API_URL");
  }

  async fetchLeads(page: number, perPage: number): Promise<MedicalCrmLead[]> {
    return this.requestWithRetry(() => this.mockFetchPage(MOCK_LEADS, page, perPage));
  }

  async fetchPatients(page: number, perPage: number): Promise<MedicalCrmPatient[]> {
    return this.requestWithRetry(() => this.mockFetchPage(MOCK_PATIENTS, page, perPage));
  }

  // Mocked page-slicer — never calls `fetch`. Reads `apiKey`/`apiUrl` so a
  // real implementation dropped in here (`fetch(`${this.apiUrl}/leads?...`,
  // { headers: { Authorization: \`Bearer ${this.apiKey}\` } })`) is a
  // same-shape swap, not a rewrite.
  private async mockFetchPage<T>(dataset: T[], page: number, perPage: number): Promise<T[]> {
    void this.apiKey;
    void this.apiUrl;
    const start = (page - 1) * perPage;
    return dataset.slice(start, start + perPage);
  }

  private async requestWithRetry<T>(fn: () => Promise<T>, attempt = 1): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS) throw err;
      const delayMs =
        err instanceof MedicalCrmRateLimitError ? err.retryAfterMs : BASE_BACKOFF_MS * 2 ** (attempt - 1);
      await sleep(delayMs);
      return this.requestWithRetry(fn, attempt + 1);
    }
  }
}
