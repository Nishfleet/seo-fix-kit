/** @param {number[]} values */
export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** @param {number} part @param {number} whole */
export const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** @param {{ medianFirstReplyHours: number | null, csat: { pct: number | null, answered: number },
 *   deflection: { pct: number | null, sessions: number }, waitingOverDay: number } | null | undefined} stats */
export function supportStatsLine(stats) {
  if (!stats) return "";
  const reply =
    stats.medianFirstReplyHours === null ? "no replies yet" : `median first reply ${stats.medianFirstReplyHours}h`;
  const csat = stats.csat.pct === null ? "CSAT no answers" : `CSAT ${stats.csat.pct}% of ${stats.csat.answered}`;
  const deflection =
    stats.deflection.pct === null
      ? "no instant answers shown"
      : `deflection ${stats.deflection.pct}% of ${stats.deflection.sessions} chats`;
  return `${reply}, ${csat}, ${deflection} (30 days); ${stats.waitingOverDay} waiting over 24h`;
}
