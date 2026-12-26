import { brokenBacklinkTargets, TARGETS_CHECKED } from "./broken-link-targets.js";
import { linkTargets } from "../../shared/wayback.js";
import {
  BACKLINKS_POINTER_KEY,
  BACKLINKS_SHOWN,
  BACKLINKS_TARGETS_KEY,
  backlinksKey,
  backlinksLiveKey,
  newsLinksKey,
  mergeBacklinkTargets,
  mergeVendorBacklinks,
  withLinkSources
} from "../../shared/backlinks.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { vendorBacklinksFor } from "./paid-backlinks.js";
import { jobScope, paidPlanKey } from "./spend-budget.js";
import { siteActivityFor } from "./site-watch.js";

/** @typedef {import("../../shared/backlinks.js").BacklinkEntry} BacklinkEntry */
/** @typedef {{ crawl: string, previous?: string, builtAt?: string, files?: number, previousFiles?: number }} BacklinksPointer */
/** @typedef {{ links: BacklinkEntry[], total?: number, sourceDomains?: number, assetLinks?: number }} CrawledLinks A domain's links file from the crawl */
/** @typedef {{ status?: string, anchor?: string, nofollow?: boolean, checkedAt?: string, reason?: string, movedTo?: string }} LinkCheck */
/** @typedef {{ pages?: Record<string, LinkCheck | undefined>, discovered?: BacklinkEntry[], checkedAt?: string, counts?: unknown }} LiveChecks A domain's live link checks file */
/** @typedef {{ links?: BacklinkEntry[], updatedAt?: string }} NewsLinks */
/** @typedef {{ url?: string, links?: unknown, sourceDomains?: string[] }} LinkTarget */
/** @typedef {NonNullable<Awaited<ReturnType<typeof import("./link-graph.js").linkProfile>>> & { backlinks?: unknown, siteActivity?: unknown }} AuditLinkProfile */
/** @typedef {{ owner_email?: string | null, access_mode?: string | null, target_url?: string | null }} BacklinksJob */

const POINTER_TTL_MS = 10 * 60_000;

/** @type {{ at: number, pointer: BacklinksPointer | null, bucket: R2Bucket | null }} */
let state = { at: 0, pointer: null, bucket: null };

/** @param {Partial<Env>} env @param {number} [now] */
async function currentPointer(env, now = Date.now()) {
  const bucket = env.REPORTS;
  if (!bucket) return null;
  if (state.bucket === bucket && now - state.at < POINTER_TTL_MS) return state.pointer;
  const object = await bucket.get(BACKLINKS_POINTER_KEY);
  const pointer = /** @type {BacklinksPointer | null} */ (object ? await object.json().catch(() => null) : null);
  state = { at: now, pointer: pointer?.crawl ? pointer : null, bucket };
  return state.pointer;
}

/** @param {Partial<Env>} env @param {string} key @returns {Promise<unknown>} the stored JSON file, or null */
async function readGzip(env, key) {
  const object = await /** @type {R2Bucket} callers check REPORTS first or catch the throw */ (env.REPORTS).get(key);
  if (!object) return null;
  return JSON.parse(await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text());
}

/** @param {Partial<Env>} env @param {string | undefined} crawl @param {string} domain */
const readDomainFile = (env, crawl, domain) =>
  crawl && env.REPORTS
    ? /** @type {Promise<CrawledLinks | null>} */ (readGzip(env, backlinksKey(crawl, domain)))
    : null;

/** @param {Partial<Env>} env @param {string} domain */
const readLiveChecks = (env, domain) =>
  /** @type {Promise<LiveChecks | null>} */ (readGzip(env, backlinksLiveKey(domain)));

/** @param {Partial<Env>} env @param {string} domain */
const readNewsLinks = (env, domain) => /** @type {Promise<NewsLinks | null>} */ (readGzip(env, newsLinksKey(domain)));

/** @param {BacklinksPointer | null | undefined} pointer */
export function comparableSamples(pointer) {
  const before = Number(pointer?.previousFiles || 0);
  const now = Number(pointer?.files || 0);
  return !before || !now || (now >= before * 0.8 && now <= before * 1.25);
}

/** @param {string} url */
const sourceDomainOf = (url) => registrableDomain(url);

/** @param {Partial<Env>} env @param {string} domain */
export async function standingSourcesFor(env, domain) {
  const sources = await checkedSourcesFor(env, domain);
  return sources && sources.filter((link) => link.verified !== "removed" && link.verified !== "page-gone");
}

/** @param {Partial<Env>} env @param {string} domain */
export async function checkedSourcesFor(env, domain) {
  const pointer = await currentPointer(env);
  if (!pointer || !domain) return null;
  const [crawled, live, news] = await Promise.all([
    readDomainFile(env, pointer.crawl, domain),
    readLiveChecks(env, domain).catch(() => null),
    readNewsLinks(env, domain).catch(() => null)
  ]);
  const checks = live?.pages || {};
  const known = new Set((crawled?.links || []).map((link) => link.source));
  const discovered = (live?.discovered || []).filter((link) => !known.has(link.source));
  for (const link of discovered) known.add(link.source);
  return [
    ...(crawled?.links || []).map((link) => {
      const check = checks[link.source];
      return check?.status === "live"
        ? { ...link, anchor: check.anchor ?? link.anchor, nofollow: check.nofollow ?? link.nofollow, verified: "live" }
        : { ...link, verified: check?.status || null };
    }),
    ...discovered.map((link) => ({ ...link, verified: "live" })),
    ...(news?.links || [])
      .filter((link) => !known.has(link.source))
      .map((link) => ({ ...link, news: true, verified: checks[link.source]?.status || null }))
  ];
}

/** @param {Partial<Env>} env @param {string} domain */
export async function goneSourcesFor(env, domain) {
  const live = domain ? await readLiveChecks(env, domain).catch(() => null) : null;
  return new Set(
    Object.entries(live?.pages || {})
      .filter(([, check]) => check?.status === "removed" || check?.status === "page-gone")
      .map(([source]) => source)
  );
}

/** @param {Partial<Env>} env @param {string} domain @param {[string, number][]} [refs] */
export async function backlinksFor(env, domain, refs = []) {
  try {
    const pointer = await currentPointer(env);
    if (!pointer || !domain) return null;
    const [crawled, previous, live, news] = await Promise.all([
      readDomainFile(env, pointer.crawl, domain),
      comparableSamples(pointer) ? readDomainFile(env, pointer.previous, domain)?.catch(() => null) : null,
      readLiveChecks(env, domain).catch(() => null),
      readNewsLinks(env, domain).catch(() => null)
    ]);
    if (!crawled && !news?.links?.length) return null;
    /** @type {CrawledLinks} */
    const file = crawled || { links: [], total: 0, sourceDomains: 0 };
    const authority = new Map(refs);
    const before = previous ? new Set(previous.links.map((link) => sourceDomainOf(link.source))) : null;
    const now = new Set(file.links.map((link) => sourceDomainOf(link.source)));
    const checks = live?.pages || {};
    const knownSources = new Set(file.links.map((link) => link.source));
    const discovered = (live?.discovered || []).filter((link) => !knownSources.has(link.source));
    for (const link of discovered) knownSources.add(link.source);
    const fresh = (news?.links || []).filter((link) => !knownSources.has(link.source));
    const links = [
      ...file.links,
      ...discovered.map((link) => ({ ...link, discovered: true })),
      ...fresh.map((link) => ({ ...link, news: true }))
    ]
      .map((link) => {
        const source = sourceDomainOf(link.source);
        const check = checks[link.source];
        return {
          ...link,
          ...(check?.status === "live"
            ? { anchor: check.anchor ?? link.anchor, nofollow: check.nofollow ?? link.nofollow }
            : {}),
          authority: authority.get(source) ?? null,
          isNew: link.discovered || link.news ? true : before ? !before.has(source) : false,
          verified: link.discovered ? "live" : check?.status || null,
          verifiedAt: link.discovered
            ? /** @type {LiveChecks} discovered links only come from the live file */ (live).checkedAt
            : check?.checkedAt || null
        };
      })
      .filter((link) => link.verified !== "removed" && link.verified !== "page-gone")
      .sort((a, b) => (b.authority ?? -1) - (a.authority ?? -1));

    return {
      crawl: pointer.crawl,
      previousCrawl: before ? pointer.previous : "",
      builtAt: pointer.builtAt,
      total: Number(file.total || 0) + discovered.length + fresh.length,
      freshLinks: fresh.slice(0, 20),
      newsUpdatedAt: news?.updatedAt || "",
      checkedAt: live?.checkedAt || "",
      liveCounts: live?.counts || null,
      lostLinks: file.links
        .filter((link) => ["removed", "page-gone"].includes(/** @type {string} */ (checks[link.source]?.status)))
        .slice(0, 20)
        .map((link) => {
          const check = /** @type {LinkCheck} the filter above kept only checked links */ (checks[link.source]);
          return {
            ...link,
            status: check.status,
            reason: check.reason || (check.status === "page-gone" ? "page-gone" : "link-removed"),
            movedTo: check.movedTo || "",
            checkedAt: check.checkedAt
          };
        }),
      nofollowedLinks: file.links
        .filter((link) => checks[link.source]?.reason === "now-nofollow")
        .slice(0, 20)
        .map((link) => ({
          ...link,
          status: "live",
          reason: "now-nofollow",
          checkedAt: /** @type {LinkCheck} the filter above kept only checked links */ (checks[link.source]).checkedAt
        })),
      sourceDomains: Number(file.sourceDomains || 0),
      assetLinksFiltered: Number(file.assetLinks || 0),
      links: links.slice(0, BACKLINKS_SHOWN),
      lostSourceDomains: before ? [...before].filter((source) => !now.has(source)).slice(0, 20) : [],
      topTargets: linkTargets(
        [...file.links, ...discovered, ...fresh].filter(
          (link) => !["removed", "page-gone"].includes(/** @type {string} */ (checks[link.source]?.status))
        ),
        TARGETS_CHECKED
      )
    };
  } catch {
    return null;
  }
}

/** @param {Partial<Env>} env @param {Iterable<unknown>} urls @param {string} [today] */
export async function rememberBacklinkTargets(env, urls, today = new Date().toISOString().slice(0, 10)) {
  if (!env.REPORTS) return;
  try {
    const object = await env.REPORTS.get(BACKLINKS_TARGETS_KEY);
    const current = /** @type {{ domains?: Record<string, string> } | null} */ (
      object ? await object.json().catch(() => null) : null
    );
    const { changed, file } = mergeBacklinkTargets(current, urls, today);
    if (changed) {
      await env.REPORTS.put(BACKLINKS_TARGETS_KEY, JSON.stringify(file), {
        httpMetadata: { contentType: "application/json" }
      });
    }
  } catch (error) {
    console.error("Backlink targets could not be saved", error);
  }
}

/** @param {Env} env @param {BacklinksJob} job @param {unknown[]} competitorUrls @param {AuditLinkProfile | null | undefined} profile
 * @param {{ bingRows?: import("../../shared/backlinks.js").BingLinkRow[] }} [options] */
export async function addPaidBacklinks(env, job, competitorUrls, profile, { bingRows = [] } = {}) {
  try {
    if (!env.REPORTS) return;
    if (!(await paidPlanKey(env, String(job.owner_email || ""), String(job.access_mode || ""), jobScope(job)))) return;
  } catch {
    return;
  }
  await rememberBacklinkTargets(env, [job.target_url, ...competitorUrls]);
  if (profile?.status !== "ready") return;
  const [crawled, vendor, activity, gone] = await Promise.all([
    backlinksFor(env, profile.target.domain, refPairs(profile)),
    vendorBacklinksFor(env, job, profile.target.domain).catch(() => null),
    siteActivityFor(env, [job.target_url, ...competitorUrls]).catch(() => []),
    goneSourcesFor(env, profile.target.domain)
  ]);
  const backlinks = withLinkSources(mergeVendorBacklinks(crawled, withAuthority(vendor, profile), gone), {
    vendorLinks: vendor?.links,
    bingRows,
    gone,
    authority: new Map(refPairs(profile))
  });
  if (backlinks) {
    const { topTargets: crawledTargets, ...shown } = /** @type {typeof backlinks & { topTargets?: LinkTarget[] }} */ (
      backlinks
    );
    const topTargets = vendor
      ? joinTargets(crawledTargets, linkTargets(vendor.links, TARGETS_CHECKED))
      : crawledTargets;
    const brokenTargets = await brokenBacklinkTargets(topTargets).catch(() => []);
    profile.backlinks = brokenTargets.length ? { ...shown, brokenTargets } : shown;
  }
  if (activity.length) profile.siteActivity = activity;
}

/** @param {...((LinkTarget | null | undefined)[] | null | undefined)} lists */
function joinTargets(...lists) {
  /** @type {Map<string, { url: string, links: number, sourceDomains: Set<string> }>} */
  const byUrl = new Map();
  for (const target of lists.flat()) {
    if (!target?.url) continue;
    const entry = byUrl.get(target.url) || { url: target.url, links: 0, sourceDomains: new Set() };
    entry.links += Number(target.links) || 0;
    for (const domain of target.sourceDomains || []) entry.sourceDomains.add(domain);
    byUrl.set(target.url, entry);
  }
  return [...byUrl.values()]
    .map((entry) => ({ ...entry, sourceDomains: [...entry.sourceDomains].sort() }))
    .sort((a, b) => b.sourceDomains.length - a.sourceDomains.length || b.links - a.links || a.url.localeCompare(b.url))
    .slice(0, TARGETS_CHECKED);
}

/** @template {{ links: { source: string }[] }} V @param {V | null | undefined} vendor @param {Parameters<typeof refPairs>[0]} profile */
function withAuthority(vendor, profile) {
  if (!vendor) return null;
  const authority = new Map(refPairs(profile));
  return {
    ...vendor,
    links: vendor.links.map((link) => ({ ...link, authority: authority.get(registrableDomain(link.source)) ?? null }))
  };
}

/** @param {{ target?: { topReferringDomains?: { domain: string, authority: number }[] } }} profile @returns {[string, number][]} */
export function refPairs(profile) {
  return (profile.target?.topReferringDomains || []).map((ref) => [ref.domain, ref.authority]);
}

export function resetBacklinksCache() {
  state = { at: 0, pointer: null, bucket: null };
}
