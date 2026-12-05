export const QUOTE_LIMIT = 6;

export async function approvedQuotes(env, limit = QUOTE_LIMIT) {
  if (!env?.WAITLIST_DB) return [];
  try {
    const { results = [] } = await env.WAITLIST_DB.prepare(
      `SELECT quote, display_name, first_score, latest_score FROM customer_feedback
        WHERE approved_at IS NOT NULL AND publish_ok = 1 AND answered_at IS NOT NULL AND TRIM(COALESCE(quote, '')) <> ''
        ORDER BY approved_at DESC LIMIT ?`
    )
      .bind(limit)
      .all();
    return results.map((row) => ({
      quote: String(row.quote).trim(),
      name: String(row.display_name || "").trim(),
      from: Number.isInteger(row.first_score) ? row.first_score : null,
      to: Number.isInteger(row.latest_score) ? row.latest_score : null
    }));
  } catch (error) {
    console.error("approved quotes failed", error);
    return [];
  }
}
