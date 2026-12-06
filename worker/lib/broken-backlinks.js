import { decodeEntities } from "../../shared/fix-apply/ops.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { cleanText } from "../../shared/text.js";
import { runBounded } from "./bounded.js";
import { politeFetcher } from "./link-outreach.js";

const RECHECKS = 25;

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
const TITLE_LOOKUPS = 10;
const KEPT_RIVALS = 5;
const TIMEOUT_MS = 8000;

async function waybackTitle(fetcher, url) {
  const lookup = await fetcher(`https://archive.org/wayback/available?url=${encodeURIComponent(url)}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const snapshot = lookup.ok ? (await lookup.json().catch(() => null))?.archived_snapshots?.closest : null;
  if (!snapshot?.available || !/^https?:\/\/web\.archive\.org\/web\/\d+\//.test(snapshot.url || "")) return "";
  const raw = snapshot.url.replace(/^http:/, "https:").replace(/\/web\/(\d+)\//, "/web/$1id_/");
  const page = await fetcher(raw, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!page.ok) return "";
  const html = (await page.text()).slice(0, 200_000);
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
  return cleanText(decodeEntities(title).replace(/\s+/g, " ").trim(), 160);
}

export async function verifyBrokenTargets(rows, { fetcher, privateAddressResolver } = {}) {
  const pages = [...new Set(rows.map((row) => row.to))].slice(0, RECHECKS);
  const get = politeFetcher(fetcher, privateAddressResolver);
  const live = new Set();
  const dead = [];
  await runBounded(pages, 4, async (url) => {
    const page = await get(url).catch(() => null);
    if (page?.ok) live.add(url);
    else if (page) dead.push(url);
  });
  const titles = new Map();
  await runBounded(dead.slice(0, TITLE_LOOKUPS), 4, async (url) => {
    titles.set(url, await waybackTitle(fetcher, url).catch(() => ""));
  });
  const checked = new Set(pages);
  return rows
    .filter((row) => checked.has(row.to) && !live.has(row.to))
    .map((row) => ({ ...row, deadTitle: titles.get(row.to) || "" }));
}

const prospectsKey = async (ownerEmail, site) =>
  `link-opps/broken/${await sha256(`${String(ownerEmail).toLowerCase()}|${registrableDomain(site)}`)}.json`;

export async function saveBrokenProspects(env, ownerEmail, site, rival, links) {
  if (!env.REPORTS || !site) return;
  const key = await prospectsKey(ownerEmail, site);
  const object = await env.REPORTS.get(key);
  const saved = object ? await object.json().catch(() => null) : null;
  const rivals = {
    ...(saved?.rivals || {}),
    [rival]: {
      checkedAt: links.checkedAt,
      rows: links.rows.map((row) => ({
        from: row.from,
        fromDomain: row.fromDomain,
        to: row.to,
        deadTitle: row.deadTitle || "",
        rank: row.rank
      }))
    }
  };
  const kept = Object.entries(rivals)
    .sort((a, b) => String(b[1].checkedAt).localeCompare(String(a[1].checkedAt)))
    .slice(0, KEPT_RIVALS);
  await env.REPORTS.put(key, JSON.stringify({ rivals: Object.fromEntries(kept) }), {
    httpMetadata: { contentType: "application/json" }
  });
}

export async function brokenProspects(env, ownerEmail, site) {
  if (!env.REPORTS || !site) return [];
  const object = await env.REPORTS.get(await prospectsKey(ownerEmail, site));
  const saved = object ? await object.json().catch(() => null) : null;
  return Object.entries(saved?.rivals || {}).flatMap(([rival, entry]) =>
    (entry?.rows || []).map((row) => ({ ...row, rival }))
  );
}
