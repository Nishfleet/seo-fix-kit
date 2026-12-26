export const QUOTE_LIMIT = 6;

const QUOTE_CACHE_SECONDS = 300;

/** @param {number} limit */
function quoteCacheKey(limit) {
  return `https://quotes.cache.invalid/approved?limit=${limit}`;
}

function quoteCache() {
  return /** @type {{ caches?: { default?: Cache } }} */ (/** @type {unknown} */ (globalThis)).caches?.default || null;
}

export async function forgetApprovedQuotes() {
  await quoteCache()
    ?.delete(quoteCacheKey(QUOTE_LIMIT))
    .catch(() => false);
}

/** @param {Env} env */
export async function approvedQuotes(env, limit = QUOTE_LIMIT) {
  if (!env?.WAITLIST_DB) return [];
  const cache = quoteCache();
  const hit = cache ? await cache.match(quoteCacheKey(limit)).catch(() => null) : null;
  const cached = hit ? await hit.json().catch(() => null) : null;
  if (Array.isArray(cached)) return cached;
  const quotes = await loadApprovedQuotes(env, limit);
  if (!quotes) return [];
  if (cache && quotes) {
    const body = new Response(JSON.stringify(quotes), {
      headers: { "content-type": "application/json", "cache-control": `max-age=${QUOTE_CACHE_SECONDS}` }
    });
    await cache.put(quoteCacheKey(limit), body).catch(() => null);
  }
  return quotes;
}

/** @param {Env} env
 * @param {number} limit */
async function loadApprovedQuotes(env, limit) {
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
    return null;
  }
}
