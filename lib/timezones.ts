// A short, common-city list — used only if the runtime genuinely lacks
// `Intl.supportedValuesOf` (older engines). This app's actual deployment
// target (modern Node on Vercel, evergreen browsers) supports it, so this
// branch is a defensive safety net, not the expected path.
const FALLBACK_TIMEZONES = [
  "UTC",
  "Europe/Istanbul",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Africa/Cairo",
  "Australia/Sydney",
];

/**
 * Every IANA timezone name the runtime actually knows about — for the
 * Operations module's flight/transfer `airportTz`/`timezone` `<select>`s
 * (Task 17's own "explicit dropdown, a standard IANA list or a library"
 * requirement). `Intl.supportedValuesOf("timeZone")` is a real, built-in
 * platform API (ES2022+; Node 18+, evergreen browsers) — using it means
 * this dropdown is always exactly as current as the JS engine's own IANA
 * database, with nothing to hand-maintain or let drift out of date, which
 * is what "or a library" would otherwise be buying.
 */
export function getIanaTimezones(): string[] {
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      return Intl.supportedValuesOf("timeZone");
    }
  } catch {
    // Fall through to the static list below.
  }
  return FALLBACK_TIMEZONES;
}
