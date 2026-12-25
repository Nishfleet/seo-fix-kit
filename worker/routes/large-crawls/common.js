/** @description What several large crawl routes share: the batch lease length, the batch size cap, path id parsing and loading a crawl the caller can see. */

export const LARGE_RENDERED_CRAWL_LEASE_MS = 15 * 60 * 1000;

export const LARGE_RENDERED_CRAWL_CHUNK_MAX = 50;

export async function loadLargeRenderedCrawlFromRequest(request, env, access, prefix) {
  const id = pathId(request.url, prefix);
  return loadLargeRenderedCrawl(env, access, id);
}

export async function loadLargeRenderedCrawl(env, access, id) {
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return { ok: false, status: 404, error: "Large crawl not found." };
  const batches = await env.WAITLIST_DB.prepare(
    `SELECT * FROM large_crawl_batches WHERE crawl_job_id = ? ORDER BY batch_index ASC`
  )
    .bind(id)
    .all();
  return { ok: true, row, batches: batches.results };
}

export function pathId(rawUrl, prefix, suffix = "") {
  const pathname = new URL(rawUrl).pathname;
  const withoutPrefix = pathname.slice(prefix.length);
  const value = suffix && withoutPrefix.endsWith(suffix) ? withoutPrefix.slice(0, -suffix.length) : withoutPrefix;
  return decodeURIComponent(value.replace(/^\/|\/$/g, ""));
}
