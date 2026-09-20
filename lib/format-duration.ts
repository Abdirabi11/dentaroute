/**
 * Formats a millisecond duration the way every admin speed/responsiveness
 * metric in this app should read — "45 mins", "2.5 hours", "1.2 days" —
 * rather than each page rolling its own copy. Originally a page-local
 * function on the WhatsApp per-agent metrics page
 * (app/[locale]/(protected)/admin/messages/agents/[agentId]/page.tsx);
 * pulled out here once the Agent Speed & Performance leaderboard needed
 * the exact same shape, rather than adding a third copy-pasted duplicate.
 */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";

  const minutes = ms / 60_000;
  if (minutes < 60) {
    const rounded = Math.round(minutes);
    return `${rounded} min${rounded === 1 ? "" : "s"}`;
  }

  const hours = minutes / 60;
  if (hours < 24) {
    return `${hours.toFixed(1)} hour${hours.toFixed(1) === "1.0" ? "" : "s"}`;
  }

  const days = hours / 24;
  return `${days.toFixed(1)} day${days.toFixed(1) === "1.0" ? "" : "s"}`;
}
