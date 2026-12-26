import {
  LINK_GRAPH_MANIFEST_KEY,
  indexKey,
  linkGap,
  packKey,
  registrableDomain,
  shardLocation,
  shardOf
} from "../../shared/link-graph.js";

/** @typedef {import("../../shared/link-graph.js").LinkGraphRef} LinkGraphRef */
/** @typedef {{ release: string, builtAt?: string }} LinkGraphManifest */
/** @typedef {{ at: number, manifest: LinkGraphManifest | null, index: DataView | null, bucket: R2Bucket | null }} LinkGraphState */
/** @typedef {LinkGraphState & { manifest: LinkGraphManifest, index: DataView }} LiveLinkGraph */
/** @typedef {Record<string, [authority: number, referringDomains: number, rank: number, refs: LinkGraphRef[]] | undefined>} ShardEntries */
/** @typedef {{ domain: string, found: boolean, authority: number, referringDomains: number, rank: number, refs: LinkGraphRef[] }} DomainLookup */

const MANIFEST_TTL_MS = 10 * 60_000;
const SHARD_CACHE = 64;

/** @type {LinkGraphState} */
let state = { at: 0, manifest: null, index: null, bucket: null };
/** @type {Map<string, ShardEntries>} */
const shards = new Map();

/** @param {Partial<Env>} env @param {number} [now] @returns {Promise<LiveLinkGraph | null>} */
async function current(env, now = Date.now()) {
  const bucket = env.REPORTS;
  if (!bucket) return null;
  if (state.bucket === bucket && now - state.at < MANIFEST_TTL_MS)
    return state.manifest ? /** @type {LiveLinkGraph} the index is kept whenever the manifest is */ (state) : null;
  const object = await bucket.get(LINK_GRAPH_MANIFEST_KEY);
  const manifest = /** @type {LinkGraphManifest | null} */ (object ? await object.json().catch(() => null) : null);
  /** @type {DataView | null} */
  let index = null;
  if (manifest?.release) {
    if (state.manifest?.release === manifest.release && state.index) index = state.index;
    else {
      const indexObject = await bucket.get(indexKey(manifest.release));
      index = indexObject ? new DataView(await indexObject.arrayBuffer()) : null;
      shards.clear();
    }
  }
  state = { at: now, manifest: index ? manifest : null, index, bucket };
  return index ? /** @type {LiveLinkGraph} */ (state) : null;
}

/** @param {Partial<Env>} env @param {LiveLinkGraph} live @param {string} domain @returns {Promise<ShardEntries>} */
async function readShard(env, live, domain) {
  const shard = shardOf(domain);
  const key = `${live.manifest.release}:${shard}`;
  const cached = shards.get(key);
  if (cached) return cached;
  const { pack, offset, length } = shardLocation(live.index, shard);
  /** @type {ShardEntries} */
  let entries = {};
  if (length) {
    const object = await /** @type {R2Bucket} current() only answers when REPORTS is bound */ (env.REPORTS).get(
      packKey(live.manifest.release, pack),
      { range: { offset, length } }
    );
    if (object) {
      const text = await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text();
      entries = JSON.parse(text);
    }
  }
  shards.set(key, entries);
  if (shards.size > SHARD_CACHE) shards.delete(/** @type {string} the map is not empty */ (shards.keys().next().value));
  return entries;
}

/** @param {Partial<Env>} env @param {unknown} input @returns {Promise<DomainLookup | null>} */
export async function lookupDomain(env, input) {
  const live = await current(env);
  if (!live) return null;
  const domain = registrableDomain(input);
  if (!domain) return { domain: "", found: false, authority: 0, referringDomains: 0, rank: 0, refs: [] };
  const entry = (await readShard(env, live, domain))[domain];
  if (!entry) return { domain, found: false, authority: 0, referringDomains: 0, rank: 0, refs: [] };
  const [authority, referringDomains, rank, refs] = entry;
  return { domain, found: true, authority, referringDomains, rank, refs };
}

/** @param {DomainLookup} row */
const profileRow = (row) => ({
  domain: row.domain,
  found: row.found,
  authority: row.authority,
  referringDomains: row.referringDomains,
  rank: row.rank,
  topReferringDomains: row.refs.map(([domain, authority]) => ({ domain, authority }))
});

/** @param {Partial<Env>} env @param {unknown} targetUrl @param {unknown[]} [competitorUrls] */
export async function linkProfile(env, targetUrl, competitorUrls = []) {
  try {
    const live = await current(env);
    if (!live) return null;
    const target = await lookupDomain(env, targetUrl);
    if (!target?.domain) return null;
    const seen = new Set([target.domain]);
    /** @type {DomainLookup[]} */
    const competitors = [];
    for (const url of competitorUrls.slice(0, 5)) {
      const row = await lookupDomain(env, url);
      if (!row?.domain || seen.has(row.domain)) continue;
      seen.add(row.domain);
      competitors.push(row);
    }
    return {
      status: /** @type {const} */ ("ready"),
      release: live.manifest.release,
      builtAt: live.manifest.builtAt,
      source: "Common Crawl web graph",
      target: profileRow(target),
      competitors: competitors.map(profileRow),
      linkGap: linkGap(target, competitors)
    };
  } catch (error) {
    return {
      status: /** @type {const} */ ("skipped"),
      warnings: [
        `Link data could not be read: ${String(/** @type {{ message?: unknown } | null} */ (error)?.message || error).slice(0, 200)}.`
      ]
    };
  }
}

const READY_TIMEOUT_MS = 800;

/** @param {any} env */
export async function linkGraphReady(env) {
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), READY_TIMEOUT_MS));
  const found = await Promise.race([current(env).catch(() => null), timeout]);
  return Boolean(found);
}

export function resetLinkGraphCache() {
  state = { at: 0, manifest: null, index: null, bucket: null };
  shards.clear();
}
