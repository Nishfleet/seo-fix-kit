export const TRACE_MAX_HOPS = 10;
export const REDIRECT_LIST_LIMIT = 500;
const PERMANENT = new Set([301, 308]);
const TEMPORARY = new Set([302, 303, 307]);

const pathOf = (value) => {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
};

const homeOf = (value) => {
  try {
    return new URL(value).pathname === "/";
  } catch {
    return false;
  }
};

/** @param {{ url: string, finalUrl?: string, status?: number, hops?: Array<{ from: string, to: string, status: number }>,
 *   loop?: boolean, tooMany?: boolean, error?: string }} trace what following the address found
 * @returns {object} the redirect path read out for a person or an agent: every hop with its code and whether it is
 *   permanent, the final URL and its status, and named problems (loop, chain of 2 or more, 302 or 307 hops, HTTPS to
 *   HTTP, an old page sent to the homepage, a final page that fails) with what to do about each
 */
export function traceSummary(trace) {
  const hops = (trace.hops || []).map((hop) => ({
    from: hop.from,
    to: hop.to,
    status: Number(hop.status) || 0,
    permanent: PERMANENT.has(Number(hop.status))
  }));
  const finalUrl = trace.finalUrl || hops.at(-1)?.to || trace.url;
  const status = Number(trace.status) || 0;
  const problems = [];
  if (trace.loop)
    problems.push({
      kind: "loop",
      detail: `${hops.at(-1)?.to || finalUrl} redirects back to an address earlier in the path, so the page never loads.`,
      fix: "Remove one of the rules so the first address points straight at the page that should load."
    });
  if (trace.tooMany)
    problems.push({
      kind: "too_many",
      detail: `The path is still redirecting after ${TRACE_MAX_HOPS} hops.`,
      fix: "Point the first address straight at the final page."
    });
  if (hops.length > 1 && !trace.loop)
    problems.push({
      kind: "chain",
      detail: `${hops.length} redirects in a row. Each hop slows visitors and crawlers, and Google stops after 10.`,
      fix: `Point ${hops[0].from} straight at ${finalUrl}, and update links to use ${finalUrl}.`
    });
  for (const hop of hops.filter((row) => TEMPORARY.has(row.status)))
    problems.push({
      kind: "temporary",
      detail: `${hop.from} uses a temporary ${hop.status} redirect.`,
      fix: "Use 301 or 308 if the move is permanent, so search engines move the old page's signals to the new one."
    });
  if (hops.some((hop) => hop.from.startsWith("https:") && hop.to.startsWith("http:")))
    problems.push({
      kind: "https_to_http",
      detail: "A hop drops from HTTPS to HTTP.",
      fix: "Keep every hop on HTTPS."
    });
  if (hops.length && !homeOf(trace.url) && homeOf(finalUrl))
    problems.push({
      kind: "to_homepage",
      detail: "An inner page redirects to the homepage, which Google treats as a soft 404.",
      fix: "Redirect it to the closest matching page, or let it return 404 or 410 if nothing replaces it."
    });
  if (!trace.loop && !trace.tooMany && status >= 400)
    problems.push({
      kind: "broken_target",
      detail: `The final address returns ${status}.`,
      fix: "Point the redirect at a page that loads."
    });
  return {
    url: trace.url,
    finalUrl,
    status,
    hops,
    hopCount: hops.length,
    loop: Boolean(trace.loop),
    ok: !problems.length,
    problems,
    ...(trace.error ? { error: trace.error } : {})
  };
}

/** @param {any} report a stored audit report
 * @param {{ migrationRows?: Array<any> }} [options] rows of a migration redirect map, when one was built
 * @returns {object} every redirect the crawl saw: crawled pages that redirect (with their stored hop list), internal
 *   links that go through a redirect (and how many pages link that way), the chains among them, and the migration
 *   map's rows. Each list is capped at REDIRECT_LIST_LIMIT.
 */
export function siteRedirects(report = {}, { migrationRows = [] } = {}) {
  const pages = [];
  const seen = new Set();
  for (const page of report.pages || []) {
    const chain = Array.isArray(page.redirectChain) ? page.redirectChain : [];
    if (!chain.length && !page.redirected) continue;
    if (seen.has(page.url)) continue;
    seen.add(page.url);
    const to = chain.at(-1)?.to || page.finalUrl || page.url;
    pages.push({
      from: page.url,
      to,
      hops: chain.map((hop) => ({ from: hop.from, to: hop.to, status: Number(hop.status) || 0 })),
      hopCount: chain.length,
      temporary: chain.some((hop) => TEMPORARY.has(Number(hop.status))),
      finalStatus: Number(page.status) || 0
    });
  }
  const links = new Map();
  for (const page of report.pages || [])
    for (const check of page.linkChecks || []) {
      if (check?.kind !== "internal" || !check.redirected || !check.url) continue;
      const row = links.get(check.url) || {
        from: check.url,
        to: check.finalUrl || "",
        finalStatus: Number(check.status) || 0,
        linkedFrom: []
      };
      if (row.linkedFrom.length < 10 && !row.linkedFrom.includes(page.url)) row.linkedFrom.push(page.url);
      row.linkCount = (row.linkCount || 0) + 1;
      links.set(check.url, row);
    }
  const linkRows = [...links.values()].sort((a, b) => b.linkCount - a.linkCount);
  const migration = migrationRows
    .filter((row) => row && row.to && row.confidence !== "keep")
    .map((row) => ({
      from: row.from,
      fromUrl: row.fromUrl,
      to: row.to,
      toUrl: row.toUrl,
      confidence: row.confidence,
      reason: row.reason || ""
    }));
  return {
    site: report.url || "",
    crawledAt: report.createdAt || report.completedAt || "",
    pages: pages.slice(0, REDIRECT_LIST_LIMIT),
    chains: pages.filter((row) => row.hopCount > 1).slice(0, REDIRECT_LIST_LIMIT),
    temporary: pages.filter((row) => row.temporary).slice(0, REDIRECT_LIST_LIMIT),
    toHomepage: [...pages, ...linkRows]
      .filter((row) => pathOf(row.from) !== "/" && pathOf(row.to) === "/")
      .slice(0, REDIRECT_LIST_LIMIT),
    redirectedLinks: linkRows.slice(0, REDIRECT_LIST_LIMIT),
    migration: migration.slice(0, REDIRECT_LIST_LIMIT),
    counts: {
      pages: pages.length,
      chains: pages.filter((row) => row.hopCount > 1).length,
      redirectedLinks: linkRows.length,
      migration: migration.length
    }
  };
}
