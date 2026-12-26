import { vendorCallBilled } from "../../shared/spend-budget.js";
import robotsParser from "robots-parser";
import { brandFromHost } from "../../shared/ai-visibility.js";
import { CRAWLER_AGENT_TOKEN, CRAWLER_USER_AGENT } from "../../shared/link-check.js";
import { registrableDomain } from "../../shared/link-graph.js";
import {
  OUTREACH_EMAIL_SCHEMA,
  contactsFromHtml,
  matchJournalistRequests,
  mentionCheck,
  outreachEmailPrompt,
  parseGdeltArticles,
  parseHnHits,
  parseMastodonStatuses,
  promisedLinkVerdict,
  prospectPageFacts,
  safeUrl,
  topicTerms
} from "../../shared/link-outreach.js";
import { matchingPage, pageLinkAssets, rivalPageGap } from "../../shared/page-link-assets.js";
import { cleanText } from "../../shared/text.js";
import { fetchPublicUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { runBounded } from "./bounded.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";

const TIMEOUT_MS = 8000;
const MAX_HTML = 400_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MENTION_PAGES = 15;
const PROMISED_CHECKS = 30;
const JOURNO_INSTANCES = ["mastodon.social", "journa.host"];
export const OUTREACH_DRAFT_COST_USD = 0.03;

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} OutreachFetcher */
/** @typedef {(hostname: string) => boolean | Promise<boolean>} AddressResolver */
/** @typedef {{ url?: string, title?: string, description?: string, rendered?: { description?: string, h1s?: string[] } | null }} OutreachReportPage */
/** @typedef {{ id?: string, url?: string, localSeoAudit?: { input?: { businessName?: string } } | null, pages?: OutreachReportPage[] }} OutreachReport The saved audit report fields outreach reads */
/** @typedef {{ ok: boolean, status: number, url: string, html: string, robotsHeader: string }} PoliteFetchResult */

export class LinkOutreachError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @template {object} T
 * @param {Env} env @param {string} key @param {number} maxAgeMs @param {number} now @param {() => Promise<T>} load
 * @returns {Promise<T & { checkedAt: string }>} */
async function cached(env, key, maxAgeMs, now, load) {
  const hit = await env.REPORTS?.get(key).catch(() => null);
  if (hit) {
    const value = await hit.json().catch(() => null);
    if (value && now - Date.parse(value.checkedAt) < maxAgeMs) return value;
  }
  const fresh = { checkedAt: new Date(now).toISOString(), ...(await load()) };
  await env.REPORTS?.put(key, JSON.stringify(fresh), { httpMetadata: { contentType: "application/json" } }).catch(
    () => {}
  );
  return fresh;
}

/** @param {OutreachFetcher} fetcher @param {string} url @returns {Promise<any>} the vendor API's JSON answer, or null */
async function getJson(fetcher, url) {
  const response = await fetcher(url, {
    headers: { accept: "application/json", "user-agent": CRAWLER_USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  return response.ok ? response.json().catch(() => null) : null;
}

/** @param {OutreachFetcher} [fetcher] @param {AddressResolver} [privateAddressResolver] */
export function politeFetcher(fetcher = safeFetch, privateAddressResolver = resolvesToPrivateAddress) {
  /** @type {Map<string, Promise<ReturnType<typeof robotsParser>>>} */
  const robots = new Map();
  /** @param {URL} url */
  const allowed = async (url) => {
    const origin = url.origin;
    if (!robots.has(origin)) {
      robots.set(
        origin,
        (async () => {
          try {
            const { response } = await fetchPublicUrl(
              fetcher,
              `${origin}/robots.txt`,
              { headers: { "user-agent": CRAWLER_USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) },
              { privateAddressResolver }
            );
            const text = response.ok ? (await response.text()).slice(0, 200_000) : "";
            return robotsParser(`${origin}/robots.txt`, text);
          } catch {
            return robotsParser(`${origin}/robots.txt`, "");
          }
        })()
      );
    }
    return (
      (await /** @type {Promise<ReturnType<typeof robotsParser>>} set just above */ (robots.get(origin))).isAllowed(
        url.href,
        CRAWLER_AGENT_TOKEN
      ) !== false
    );
  };
  /** @param {unknown} value @returns {Promise<PoliteFetchResult | null>} */
  return async (value) => {
    const url = safeUrl(value);
    if (!url || !(await allowed(url))) return null;
    try {
      const { response, finalUrl } = await fetchPublicUrl(
        fetcher,
        url.href,
        {
          headers: { accept: "text/html,application/xhtml+xml", "user-agent": CRAWLER_USER_AGENT },
          signal: AbortSignal.timeout(TIMEOUT_MS)
        },
        { privateAddressResolver }
      );
      const type = response.headers.get("content-type") || "";
      const html = /html/i.test(type) ? (await response.text()).slice(0, MAX_HTML) : "";
      return {
        ok: response.ok,
        status: response.status,
        url: finalUrl,
        html,
        robotsHeader: response.headers.get("x-robots-tag") || ""
      };
    } catch {
      return null;
    }
  };
}

/** @param {OutreachReport | null | undefined} report @param {unknown} [override] */
export function brandFor(report, override = "") {
  return (
    cleanText(override, 80) ||
    cleanText(report?.localSeoAudit?.input?.businessName || "", 80) ||
    brandFromHost(report?.url || "")
  );
}

/** @param {Env} env @param {OutreachReport | null | undefined} report @param {{ brand?: string, fetcher?: OutreachFetcher, privateAddressResolver?: AddressResolver, now?: number }} [options] */
export async function unlinkedMentionsFor(
  env,
  report,
  { brand = "", fetcher = safeFetch, privateAddressResolver, now = Date.now() } = {}
) {
  const site = registrableDomain(report?.url || "");
  const name = brandFor(report, brand);
  if (!site || name.length < 3) return { status: "empty", site, brand: name, mentions: [] };
  const key = `link-outreach/mentions/${site}/${encodeURIComponent(name.toLowerCase())}.json`;
  return cached(env, key, DAY_MS, now, async () => {
    const quoted = encodeURIComponent(`"${name}"`);
    const [news, hn] = await Promise.all([
      getJson(
        fetcher,
        `https://api.gdeltproject.org/api/v2/doc/doc?query=${quoted}&mode=artlist&format=json&maxrecords=40&timespan=3months&sort=datedesc`
      ).catch(() => null),
      getJson(fetcher, `https://hn.algolia.com/api/v1/search_by_date?query=${quoted}&tags=story&hitsPerPage=20`).catch(
        () => null
      )
    ]);
    /** @type {Set<string>} */
    const seen = new Set();
    const candidates = [...parseGdeltArticles(news), ...parseHnHits(hn)].filter((row) => {
      const domain = registrableDomain(row.url);
      if (!domain || domain === site || seen.has(row.url)) return false;
      seen.add(row.url);
      return true;
    });
    const get = politeFetcher(fetcher, privateAddressResolver);
    const checked = await runBounded(candidates.slice(0, MENTION_PAGES), 4, async (row) => {
      const page = await get(row.url);
      if (!page?.ok || !page.html) return null;
      const check = mentionCheck(page.html, name, site);
      return check.mentioned ? { ...row, domain: registrableDomain(row.url), ...check } : null;
    });
    const mentions = checked.filter((row) => row !== null);
    return {
      status: "ready",
      site,
      brand: name,
      searched: candidates.length,
      mentions: mentions.filter((row) => !row.linked),
      linked: mentions.filter((row) => row.linked).length
    };
  });
}

/** @param {Env} env @param {OutreachReport | null | undefined} report @param {unknown[]} [brands] @returns {Promise<any[]>} the cached mention rows, as saved JSON read back from R2 */
export async function cachedMentions(env, report, brands = []) {
  const site = registrableDomain(report?.url || "");
  if (!site) return [];
  const names = [...new Set([brandFor(report), ...brands.map((name) => cleanText(name, 80))])].filter(
    (name) => name.length >= 3
  );
  /** @type {any[]} */
  const rows = [];
  for (const name of names) {
    const hit = await env.REPORTS?.get(
      `link-outreach/mentions/${site}/${encodeURIComponent(name.toLowerCase())}.json`
    ).catch(() => null);
    const value = hit ? await hit.json().catch(() => null) : null;
    rows.push(...(Array.isArray(value?.mentions) ? value.mentions : []));
  }
  return rows;
}

/** @param {Env} env @param {OutreachReport | undefined} report @param {{ fetcher?: OutreachFetcher, now?: number }} [options] */
export async function journalistRequestsFor(env, report, { fetcher = safeFetch, now = Date.now() } = {}) {
  const terms = topicTerms(report);
  const feed = await cached(env, "link-outreach/journorequests.json", HOUR_MS, now, async () => {
    const lists = await Promise.all(
      JOURNO_INSTANCES.flatMap((instance) =>
        ["journorequest", "prrequest"].map((tag) =>
          getJson(fetcher, `https://${instance}/api/v1/timelines/tag/${tag}?limit=40`)
            .then((payload) => parseMastodonStatuses(payload, instance))
            .catch(() => [])
        )
      )
    );
    return { requests: lists.flat() };
  });
  return {
    status: "ready",
    checkedAt: feed.checkedAt,
    terms: terms.slice(0, 12),
    requests: matchJournalistRequests(feed.requests || [], terms, now)
  };
}

/** @param {Env} env @param {unknown} domainInput @param {{ fetcher?: OutreachFetcher, privateAddressResolver?: AddressResolver, now?: number, siteLanguage?: unknown }} [options] */
export async function contactsFor(
  env,
  domainInput,
  { fetcher = safeFetch, privateAddressResolver, now = Date.now(), siteLanguage = "" } = {}
) {
  const contacts = await siteContacts(env, domainInput, { fetcher, privateAddressResolver, now });
  const yours = String(siteLanguage || "")
    .toLowerCase()
    .split(/[-_]/)[0];
  return {
    ...contacts,
    languageMismatch: Boolean(yours && contacts.language && contacts.language !== yours),
    siteLanguage: yours
  };
}

/** @param {Env} env @param {unknown} domainInput @param {{ fetcher?: OutreachFetcher, privateAddressResolver?: AddressResolver, now: number }} options */
async function siteContacts(env, domainInput, { fetcher, privateAddressResolver, now }) {
  const domain = registrableDomain(domainInput);
  if (!domain) throw new LinkOutreachError("Pass a site, like blog.com.", 400, "BAD_DOMAIN");
  return cached(env, `link-outreach/contacts-v3/${domain}.json`, 30 * DAY_MS, now, async () => {
    const get = politeFetcher(fetcher, privateAddressResolver);
    const home = (await get(`https://${domain}/`)) || (await get(`https://www.${domain}/`));
    if (!home?.ok)
      return {
        domain,
        emails: [],
        pages: [],
        socials: [],
        writeForUs: false,
        guestPostPage: "",
        sellsLinks: [],
        siteKind: [],
        language: "",
        reachable: false
      };
    const first = contactsFromHtml(home.html, home.url);
    const more = await runBounded(first.pages.slice(0, 3), 3, async (url) => {
      const page = await get(url);
      return page?.ok ? contactsFromHtml(page.html, page.url) : null;
    });
    const all = [first, .../** @type {(typeof first)[]} */ (more.filter(Boolean))];
    /** @param {"emails" | "pages" | "socials"} key @param {number} limit */
    const unique = (key, limit) => [...new Set(all.flatMap((row) => row[key]))].slice(0, limit);
    return {
      domain,
      reachable: true,
      emails: unique("emails", 6),
      pages: unique("pages", 4),
      socials: unique("socials", 4),
      writeForUs: all.some((row) => row.writeForUs),
      guestPostPage: all.find((row) => row.guestPostPage)?.guestPostPage || "",
      sellsLinks: [
        ...new Map(all.flatMap((row) => row.sellsLinks || []).map((row) => [row.label, row])).values()
      ].slice(0, 3),
      siteKind: first.siteKind || [],
      language: first.language || ""
    };
  });
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {{ fetcher?: OutreachFetcher, privateAddressResolver?: AddressResolver, now?: number, watch?: boolean, staleBefore?: string }} [options] */
export async function checkPromisedLinks(
  env,
  ownerEmail,
  site,
  { fetcher = safeFetch, privateAddressResolver, now = Date.now(), watch = false, staleBefore = "" } = {}
) {
  /** @type {D1Result<{ prospect_domain: string, link_url: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    watch
      ? `SELECT prospect_domain, link_url FROM outreach_prospects WHERE owner_email = ? AND site_domain = ?
          AND link_url != '' AND status IN ('replied', 'won') AND COALESCE(link_checked_at, '') < ?
          ORDER BY COALESCE(link_checked_at, '') ASC LIMIT ?`
      : `SELECT prospect_domain, link_url FROM outreach_prospects WHERE owner_email = ? AND site_domain = ?
          AND link_url != '' AND status IN ('replied', 'won', 'lost') ORDER BY updated_at DESC LIMIT ?`
  )
    .bind(
      ...(watch
        ? [ownerEmail, site, staleBefore || new Date(now).toISOString(), PROMISED_CHECKS]
        : [ownerEmail, site, PROMISED_CHECKS])
    )
    .all();
  const get = politeFetcher(fetcher, privateAddressResolver);
  const stamp = new Date(now).toISOString();
  return runBounded(rows.results || [], 4, async (row) => {
    const verdict = promisedLinkVerdict(await get(row.link_url).catch(() => null), site);
    await env.WAITLIST_DB.prepare(
      `UPDATE outreach_prospects SET link_status = ?, link_checked_at = ?,
        status = CASE WHEN ? = 'live' AND status = 'replied' THEN 'won' ELSE status END,
        won_at = CASE WHEN ? = 'live' AND won_at IS NULL THEN ? ELSE won_at END
        WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ?`
    )
      .bind(verdict.status, stamp, verdict.status, verdict.status, stamp, ownerEmail, site, row.prospect_domain)
      .run();
    return { domain: row.prospect_domain, linkUrl: row.link_url, ...verdict, checkedAt: stamp };
  });
}

/** @param {any} opportunity the prospect being pitched
 * @param {OutreachFetcher} [fetcher] the fetcher to read the page with
 * @param {AddressResolver} [privateAddressResolver] refuses hosts that resolve to private addresses
 * @returns {Promise<null | { url: string, title: string, facts: string[], linkSentence: string, linkedRival: string }>} the facts on the prospect's most relevant page, or null when it can't be read */
export async function prospectPage(opportunity = {}, fetcher = safeFetch, privateAddressResolver = undefined) {
  const domain = registrableDomain(opportunity.domain || "");
  if (!domain) return null;
  const url = [
    opportunity.brokenLink?.from,
    opportunity.listUrl,
    ...(opportunity.keywords || []).map((/** @type {{ url?: string } | null} */ row) => row?.url),
    `https://${domain}/`
  ].find((value) => value && registrableDomain(value) === domain);
  const result = await politeFetcher(fetcher, privateAddressResolver)(url).catch(() => null);
  if (!result?.ok || !result.html) return null;
  const facts = prospectPageFacts(result.html, opportunity.linksTo || []);
  return facts.facts.length ? { url: result.url || url, ...facts } : null;
}

/** @param {Env} env @param {{ ownerEmail: string, accessMode: unknown, report: OutreachReport | null | undefined, opportunity: { domain: string, reasons?: string[], pitchUrl?: string, brokenLink?: import("../../shared/link-outreach.js").BrokenLinkPitch | null }, contactName?: unknown }} input opportunity is the prospect being pitched: the route finds it by domain in the saved opportunities @param {{ fetcher?: OutreachFetcher, now?: number }} [options] */
export async function draftOutreachEmail(
  env,
  { ownerEmail, accessMode, report, opportunity, contactName = "" },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!env?.AI_VISIBILITY_ANTHROPIC_API_KEY)
    throw new LinkOutreachError("AI outreach drafts aren't switched on yet.", 503, "OUTREACH_DRAFTS_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new LinkOutreachError(
      "AI outreach drafts come with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(OUTREACH_DRAFT_COST_USD)))
    throw new LinkOutreachError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const site = registrableDomain(report?.url || "");
  const home = (report?.pages || [])[0] || {};
  const page = await prospectPage(opportunity, fetcher);
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  let payload;
  try {
    const response = await meteredAiFetch(env, "outreach-drafts", fetcher, { charged: true })(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          output_config: { effort: "low", format: { type: "json_schema", schema: OUTREACH_EMAIL_SCHEMA } },
          messages: [
            {
              role: "user",
              content: outreachEmailPrompt({
                site,
                prospect: opportunity.domain,
                reasons: opportunity.reasons || [],
                pitchUrl: opportunity.pitchUrl || "",
                brokenLink: opportunity.brokenLink || null,
                contactName: cleanText(contactName, 60),
                siteSummary: cleanText(home.description || home.rendered?.description || home.title || "", 300),
                page
              })
            }
          ]
        }),
        signal: AbortSignal.timeout(60_000)
      }
    );
    if (!response.ok) allowance.refund(OUTREACH_DRAFT_COST_USD);
    payload = response.ok ? await response.json().catch(() => null) : null;
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(OUTREACH_DRAFT_COST_USD);
    throw error;
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-outreach-drafts", allowance, now);
  }
  const text =
    (payload?.content || []).find((/** @type {{ type?: string, text?: string }} */ block) => block.type === "text")
      ?.text || "";
  const draft = parseJson(text, null);
  if (!draft?.subject || !draft?.body)
    throw new LinkOutreachError("The email writer didn't return a usable draft. Try again.", 502, "DRAFT_FAILED");
  return { subject: cleanText(draft.subject, 120), body: String(draft.body).slice(0, 3000) };
}

/** @param {any} report the owner's report
 * @param {{ rivalUrl?: string, rivalTitle?: string }} rival the rival page that earns links
 * @param {{ fetcher?: typeof fetch, privateAddressResolver?: (host: string) => Promise<boolean> | boolean }} [options]
 * @returns {Promise<{ rivalUrl: string, ourPage: string, missing: { key: string, rival: string, ours: string, proof: string }[] }>}
 * what the rival page gives writers that the owner's page on the same subject lacks */
export async function rivalPageGapFor(report, rival = {}, { fetcher = safeFetch, privateAddressResolver } = {}) {
  const rivalUrl = safeUrl(rival.rivalUrl || "")?.href || "";
  const site = registrableDomain(report?.url || "");
  if (!rivalUrl || registrableDomain(rivalUrl) === site)
    throw new LinkOutreachError("Pass a rival page's URL.", 400, "BAD_URL");
  const get = politeFetcher(fetcher, privateAddressResolver);
  const theirs = await get(rivalUrl).catch(() => null);
  if (!theirs?.ok || !theirs.html)
    throw new LinkOutreachError("That rival page didn't load, or its robots.txt blocks us.", 502, "RIVAL_UNREACHABLE");
  const pages = (report?.pages || []).filter(
    (/** @type {{ url?: string } | null} */ page) => registrableDomain(page?.url || "") === site
  );
  const ourUrl = matchingPage(`${rival.rivalTitle || ""} ${rivalUrl}`, pages);
  const ours = ourUrl ? await get(ourUrl).catch(() => null) : null;
  return {
    rivalUrl,
    ...rivalPageGap(
      { url: rivalUrl, assets: pageLinkAssets(theirs.html, theirs.url || rivalUrl) },
      ours?.ok && ours.html ? { url: ourUrl, assets: pageLinkAssets(ours.html, ours.url || ourUrl) } : null
    )
  };
}
