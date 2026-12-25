export const LINK_GRAPH_SHARDS = 16384;

export const LINK_GRAPH_TOP_REFS = 50;
export const LINK_GRAPH_PREFIX = "link-graph";
export const LINK_GRAPH_MANIFEST_KEY = `${LINK_GRAPH_PREFIX}/current.json`;

const MULTI_LABEL_SUFFIXES = new Set(
  (
    "co.uk org.uk ac.uk gov.uk me.uk ltd.uk plc.uk net.uk com.au net.au org.au edu.au gov.au co.nz org.nz net.nz " +
    "co.za org.za co.in net.in org.in firm.in gen.in ind.in co.jp ne.jp or.jp ac.jp go.jp co.kr or.kr com.br net.br " +
    "org.br com.mx org.mx com.ar com.co com.tr com.cn net.cn org.cn com.hk com.sg com.my com.ph com.tw com.vn " +
    "com.pk com.ng com.eg com.sa com.ua co.il co.id co.th ac.th com.pe com.ec com.uy com.do com.gt com.bd " +
    "co.at or.at ac.at com.pl net.pl org.pl com.es org.es com.gr com.cy com.mt co.hu co.ke co.tz co.ug co.zw " +
    "com.gh com.qa com.kw com.om com.bh com.lb com.np com.lk org.il net.il ac.il co.ma com.ve com.bo com.py " +
    "com.sv com.ni com.pa com.cu com.jm co.cr com.kh com.mm"
  ).split(" ")
);

export const HOSTING_SUFFIXES = new Set(
  (
    "wixsite.com github.io gitlab.io myshopify.com blogspot.com wordpress.com wpcomstaging.com netlify.app " +
    "pages.dev workers.dev vercel.app herokuapp.com webflow.io squarespace.com weebly.com substack.com tumblr.com " +
    "ghost.io framer.website framer.app carrd.co notion.site firebaseapp.com web.app appspot.com " +
    "azurewebsites.net onrender.com fly.dev railway.app glitch.me replit.app square.site godaddysites.com " +
    "mystrikingly.com jimdosite.com wpengine.com kinsta.cloud hubspotpagebuilder.com hs-sites.com " +
    "myportfolio.com bigcartel.com tilda.ws webnode.page site123.me ueniweb.com business.site"
  ).split(" ")
);

/** @param {unknown} value */
export function cleanHost(value) {
  let host = String(value || "")
    .trim()
    .toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(host)) {
    try {
      host = new URL(host).hostname;
    } catch {
      return "";
    }
  }
  host = host
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : "";
}

/** @param {unknown} value */
export function registrableDomain(value) {
  const host = cleanHost(value);
  if (!host || /^\d+(\.\d+){3}$/.test(host)) return "";
  const labels = host.split(".");
  const lastTwo = labels.slice(-2).join(".");
  const keep = MULTI_LABEL_SUFFIXES.has(lastTwo) || HOSTING_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.length <= keep ? host : labels.slice(-keep).join(".");
}

/** @param {unknown} name */
export function reverseDomain(name) {
  return String(name || "")
    .split(".")
    .reverse()
    .join(".");
}

/** @param {string} text */
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** @param {string} domain */
export function shardOf(domain) {
  return fnv1a(domain) % LINK_GRAPH_SHARDS;
}

/** @param {number} harmonicPos
 * @param {number} pagerankPos
 * @param {number} total */
export function authorityScore(harmonicPos, pagerankPos, total) {
  if (!(total > 1) || !(harmonicPos >= 1)) return 0;
  const pr = pagerankPos >= 1 ? pagerankPos : harmonicPos;
  const position = Math.min(total, Math.sqrt(harmonicPos * pr));
  const share = 1 - Math.log(position) / Math.log(total);
  return Math.max(0, Math.min(100, Math.round(100 * Math.sqrt(Math.max(0, share)))));
}

/** @param {DataView} index
 * @param {number} shard */
export function shardLocation(index, shard) {
  const base = shard * 12;
  return {
    pack: index.getUint32(base, true),
    offset: index.getUint32(base + 4, true),
    length: index.getUint32(base + 8, true)
  };
}

/** @param {string} release
 * @param {number} pack */
export function packKey(release, pack) {
  return `${LINK_GRAPH_PREFIX}/${release}/pack-${String(pack).padStart(4, "0")}.bin`;
}

/** @param {string} release */
export function indexKey(release) {
  return `${LINK_GRAPH_PREFIX}/${release}/index.bin`;
}

/** @typedef {[domain: string, authority: number]} LinkGraphRef */
/** @typedef {{ domain?: string, refs?: LinkGraphRef[] }} LinkGraphDomain */
/** @typedef {{ domain: string, authority: number, linksTo: (string | undefined)[] }} LinkGapRow */

/** @param {LinkGraphDomain | null | undefined} target
 * @param {LinkGraphDomain[]} competitors
 * @returns {LinkGapRow[]} */
export function linkGap(target, competitors, limit = 25) {
  const own = new Set((target?.refs || []).map(([domain]) => domain));
  if (target?.domain) own.add(target.domain);
  /** @type {Map<string, LinkGapRow>} */
  const gap = new Map();
  for (const competitor of competitors) {
    for (const [domain, authority] of competitor.refs || []) {
      if (own.has(domain) || domain === competitor.domain) continue;
      const row = gap.get(domain) || { domain, authority, linksTo: [] };
      if (!row.linksTo.includes(competitor.domain)) row.linksTo.push(competitor.domain);
      gap.set(domain, row);
    }
  }
  return [...gap.values()]
    .sort(
      (a, b) => b.linksTo.length - a.linksTo.length || b.authority - a.authority || a.domain.localeCompare(b.domain)
    )
    .slice(0, limit);
}

/** @param {{ status?: string, target: { domain?: string, authority?: number, referringDomains?: number }, linkGap: unknown[], backlinks?: { total?: unknown } | null } | null | undefined} profile */
export function linkProfileTeaser(profile) {
  if (profile?.status !== "ready") return null;
  return {
    status: "locked",
    domain: profile.target.domain,
    authority: profile.target.authority,
    referringDomains: profile.target.referringDomains,
    linkGapCount: profile.linkGap.length,
    ...(profile.backlinks ? { backlinkCount: Number(profile.backlinks.total || 0) } : {})
  };
}
