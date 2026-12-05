import {
  BACKLINKS_POINTER_KEY,
  BACKLINKS_SHOWN,
  BACKLINKS_TARGETS_KEY,
  backlinksKey,
  mergeBacklinkTargets
} from "../../shared/backlinks.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { hasAnyPaidPlan } from "./paid-features.js";

const POINTER_TTL_MS = 10 * 60_000;

let state = { at: 0, pointer: null, bucket: null };

async function currentPointer(env, now = Date.now()) {
  const bucket = env.REPORTS;
  if (!bucket) return null;
  if (state.bucket === bucket && now - state.at < POINTER_TTL_MS) return state.pointer;
  const object = await bucket.get(BACKLINKS_POINTER_KEY);
  const pointer = object ? await object.json().catch(() => null) : null;
  state = { at: now, pointer: pointer?.crawl ? pointer : null, bucket };
  return state.pointer;
}

async function readDomainFile(env, crawl, domain) {
  if (!crawl || !env.REPORTS) return null;
  const object = await env.REPORTS.get(backlinksKey(crawl, domain));
  if (!object) return null;
  return JSON.parse(await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text());
}

const sourceDomainOf = (url) => registrableDomain(url);

export async function backlinksFor(env, domain, refs = []) {
  try {
    const pointer = await currentPointer(env);
    if (!pointer || !domain) return null;
    const [file, previous] = await Promise.all([
      readDomainFile(env, pointer.crawl, domain),
      readDomainFile(env, pointer.previous, domain).catch(() => null)
    ]);
    if (!file) return null;
    const authority = new Map(refs);
    const before = previous ? new Set(previous.links.map((link) => sourceDomainOf(link.source))) : null;
    const now = new Set(file.links.map((link) => sourceDomainOf(link.source)));
    const links = file.links
      .map((link) => {
        const source = sourceDomainOf(link.source);
        return { ...link, authority: authority.get(source) ?? null, isNew: before ? !before.has(source) : false };
      })
      .sort((a, b) => (b.authority ?? -1) - (a.authority ?? -1))
      .slice(0, BACKLINKS_SHOWN);
    return {
      crawl: pointer.crawl,
      previousCrawl: before ? pointer.previous : "",
      builtAt: pointer.builtAt,
      total: Number(file.total || 0),
      sourceDomains: Number(file.sourceDomains || 0),
      assetLinksFiltered: Number(file.assetLinks || 0),
      links,
      lostSourceDomains: before ? [...before].filter((source) => !now.has(source)).slice(0, 20) : []
    };
  } catch {
    return null;
  }
}

export async function rememberBacklinkTargets(env, urls, today = new Date().toISOString().slice(0, 10)) {
  if (!env.REPORTS) return;
  try {
    const object = await env.REPORTS.get(BACKLINKS_TARGETS_KEY);
    const current = object ? await object.json().catch(() => null) : null;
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

export async function addPaidBacklinks(env, job, competitorUrls, profile) {
  try {
    if (!env.REPORTS || !(await hasAnyPaidPlan(env, job.owner_email || "", { accessMode: job.access_mode }))) return;
  } catch {
    return;
  }
  await rememberBacklinkTargets(env, [job.target_url, ...competitorUrls]);
  if (profile?.status !== "ready") return;
  const backlinks = await backlinksFor(env, profile.target.domain, refPairs(profile));
  if (backlinks) profile.backlinks = backlinks;
}

export function refPairs(profile) {
  return (profile.target?.topReferringDomains || []).map((ref) => [ref.domain, ref.authority]);
}

export function resetBacklinksCache() {
  state = { at: 0, pointer: null, bucket: null };
}
