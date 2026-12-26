import { parseForumReply } from "../../shared/ai-visibility-depth.js";
import { robotsAccess } from "../../shared/robots-access.js";
import {
  DEFAULT_KEYWORDS,
  currentKeywords,
  DEFAULT_SUBREDDITS,
  LEAD_STATUSES,
  MIN_INTENT,
  SEARCH_SOURCES,
  cleanKeywords,
  cleanSources,
  cleanSubreddits,
  finishReply,
  intentScore,
  leadBrand,
  leadFindings,
  leadReplyPrompt,
  leadView,
  replyWarnings,
  selfPromoBanned,
  siteFromText,
  templateReply,
  threadFromUrl,
  toolFindings,
  xSearchQuery
} from "../../shared/social-leads.js";
import { cleanText } from "../../shared/text.js";
import { publicUrlStatus, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { askJudge, judgeEngine } from "./ai-answer-engines.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} LeadFetcher */
/** @typedef {{ ownerEmail: string, accessMode?: string }} LeadOwnerAccess The signed-in owner a lead call acts for */
/** @typedef {{ owner_email: string, mode: string, enabled: number, keywords_json: string, subreddits_json: string, sources_json: string, brand: string | null, site_url: string | null, updated_at: string, last_scan_at: string | null, last_scan_json: string | null }} LeadSettingsRow A social_lead_settings row */
/** @typedef {{ id: string, owner_email: string, mode: string, source: string, post_id: string, url: string, title: string, body: string, author: string, community: string, posted_at: string | null, keyword: string, intent: number, intent_reasons_json: string | null, site_url: string, audit_status: string, findings_json: string | null, draft: string | null, draft_status: string, checks_json: string | null, warnings_json: string | null, status: string, found_at: string, updated_at: string }} LeadRow A social_leads row */
/** @typedef {{ source: string, postId: string, url: string, title: string, body: string, author: string, community: string, postedAt: string | null, links: string[], keyword: string }} FoundPost A post a search or the owner turned up */
/** @typedef {{ reddit: number, x: number, scope: string }} SearchBudget What is left of today's Reddit calls and X post reads */
/** @typedef {{ take: (usd: number, kind?: string) => Promise<boolean> | boolean, refund: (usd: number, kind?: string) => void }} SpendAllowance */
/** @typedef {{ fetcher?: LeadFetcher, now?: number, manual?: boolean, plan?: string, redditBearer?: string, audit?: MiniAuditRunner, inspect?: (env: Env, url: string, tool: string) => Promise<any>, isPrivate?: (hostname: string) => Promise<boolean>, appOrigin?: string, ctx?: unknown }} LeadRunOptions */
/** @typedef {(url: string, env: Env, options: { maxPages: number, appOrigin: string }) => Promise<any>} MiniAuditRunner */

const DAY_MS = 86_400_000;
const SCAN_EVERY_MS = 4 * 3_600_000;
const STUCK_MS = 30 * 60_000;
const TIMEOUT_MS = 15_000;
const LEAD_PLANS = new Set(["agency_workspace", "proof_monitoring", "founder"]);
export const X_POST_READ_USD = 0.005;
export const SOCIAL_LEAD_LIMITS = Object.freeze({
  leadsPerDay: 25,
  scansPerDay: 8,
  manualPerDay: 30,
  perSearch: 25,
  dueOwnersPerRun: 5,
  xPostsPerDay: Object.freeze({ proof_monitoring: 100, agency_workspace: 300, founder: 200 }),
  redditCallsPerDay: 400
});

const REDDIT_TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const REDDIT_API = "https://oauth.reddit.com";
const X_SEARCH_URL = "https://api.x.com/2/tweets/search/recent";

export class SocialLeadError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {unknown} value */
const truthy = (value) => /^(1|true|yes|on|approved)$/i.test(String(value || "").trim());

/** @param {Env} env @param {keyof Env} name @param {number} fallback */
const limitOf = (env, name, fallback) => {
  const value = Number(env?.[name]);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
};

/** @param {Env} env */
export function sourceStatus(env) {
  const redditKeys = Boolean(env?.REDDIT_CLIENT_ID && env?.REDDIT_CLIENT_SECRET);
  const redditApproved = truthy(env?.REDDIT_DATA_API_APPROVED);
  return {
    reddit: {
      on: redditKeys && redditApproved,
      reason: !redditKeys
        ? "Add REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET from a Reddit app approved for the Data API."
        : !redditApproved
          ? "Set REDDIT_DATA_API_APPROVED once Reddit has approved this use in writing."
          : ""
    },
    x: {
      on: Boolean(env?.X_BEARER_TOKEN),
      reason: env?.X_BEARER_TOKEN ? "" : "Add X_BEARER_TOKEN from your own X developer app (pay per use)."
    },
    manual: { on: true, reason: "" }
  };
}

/** @param {Env} env @param {LeadOwnerAccess | null | undefined} access @param {string} mode @returns {Promise<{ plan: string }>} */
export async function leadAccess(env, access, mode) {
  if (!mode) throw new SocialLeadError("mode is agency or dogfood.", 400, "BAD_MODE");
  if (mode === "dogfood") {
    if (access?.accessMode !== "founder-override")
      throw new SocialLeadError("Dogfood mode is only for the SEO Fix Kit owner account.", 403, "OWNER_ONLY");
    return { plan: "founder" };
  }
  const plan = await paidPlanKey(env, access?.ownerEmail || "", access?.accessMode || "");
  if (!LEAD_PLANS.has(plan))
    throw new SocialLeadError(
      "The social lead finder comes with Pro and Agency Workspace. Choose one under Billing to turn it on.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  return { plan };
}

/** @param {number} now */
const today = (now) => new Date(now).toISOString().slice(0, 10);

/** @param {Env} env @param {string} scope @param {string} kind @param {number} now */
async function usage(env, scope, kind, now) {
  /** @type {{ count: number } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT count FROM social_lead_usage WHERE day = ? AND scope = ? AND kind = ?`
  )
    .bind(today(now), scope, kind)
    .first();
  return Number(row?.count || 0);
}

/** @param {Env} env @param {string} scope @param {string} kind @param {number} count @param {number} now */
async function addUsage(env, scope, kind, count, now) {
  if (!count) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO social_lead_usage (day, scope, kind, count) VALUES (?, ?, ?, ?) ON CONFLICT(day, scope, kind) DO
      UPDATE SET count = social_lead_usage.count + excluded.count`
  )
    .bind(today(now), scope, kind, count)
    .run();
}

/** @param {string} owner @param {string} mode */
const ownerScope = (owner, mode) => `${owner}|${mode}`;

/** @param {string} plan */
export function xPostsPerDay(plan) {
  return /** @type {Readonly<Record<string, number>>} */ (SOCIAL_LEAD_LIMITS.xPostsPerDay)[plan] ?? 0;
}

/** @param {LeadSettingsRow | null} row @param {string} mode */
function settingsView(row, mode) {
  return {
    mode,
    enabled: Boolean(row?.enabled),
    keywords: row
      ? currentKeywords(mode, parseJson(row.keywords_json, []))
      : [.../** @type {Readonly<Record<string, string[]>>} */ (DEFAULT_KEYWORDS)[mode]],
    subreddits: row
      ? parseJson(row.subreddits_json, [])
      : [.../** @type {Readonly<Record<string, string[]>>} */ (DEFAULT_SUBREDDITS)[mode]],
    sources: row ? parseJson(row.sources_json, []) : [...SEARCH_SOURCES],
    brand: row?.brand || "",
    siteUrl: row?.site_url || "",
    lastScanAt: row?.last_scan_at || null,
    lastScan: parseJson(row?.last_scan_json, {})
  };
}

/** @param {Env} env @param {string} owner @param {string} mode */
export async function leadSettings(env, owner, mode) {
  /** @type {LeadSettingsRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM social_lead_settings WHERE owner_email = ? AND mode = ?`)
    .bind(owner, mode)
    .first();
  return settingsView(row, mode);
}

/** @param {Env} env @param {string} owner @param {string} mode @param {{ siteUrl?: unknown, site_url?: unknown, enabled?: unknown, keywords?: unknown, subreddits?: unknown, sources?: unknown, brand?: unknown }} [input] @param {{ now?: number }} [options] */
export async function saveLeadSettings(env, owner, mode, input = {}, { now = Date.now() } = {}) {
  const current = await leadSettings(env, owner, mode);
  /** @param {string} key */
  const has = (key) => Object.hasOwn(input || {}, key);
  let siteUrl = current.siteUrl;
  if (has("siteUrl") || has("site_url")) {
    const raw = String(input.siteUrl ?? input.site_url ?? "").trim();
    if (raw) {
      const checked = publicUrlStatus(raw);
      if (!checked.ok) throw new SocialLeadError(checked.error, 400, "BAD_SITE_URL");
      siteUrl = checked.url;
    } else siteUrl = "";
  }
  const next = {
    enabled: has("enabled") ? Boolean(input.enabled) : current.enabled,
    keywords: has("keywords") ? cleanKeywords(input.keywords) : current.keywords,
    subreddits: has("subreddits") ? cleanSubreddits(input.subreddits) : current.subreddits,
    sources: has("sources") ? cleanSources(input.sources) : current.sources,
    brand: has("brand") ? cleanText(input.brand, 80) : current.brand,
    siteUrl
  };
  if (next.enabled && !next.keywords.length)
    throw new SocialLeadError("Add at least one keyword before switching scans on.", 400, "NO_KEYWORDS");
  if (mode === "agency" && next.enabled && !next.brand && !next.siteUrl)
    throw new SocialLeadError("Add your agency's name or site so every draft can say who you are.", 400, "NO_BRAND");
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO social_lead_settings (owner_email, mode, enabled, keywords_json, subreddits_json, sources_json, brand,
      site_url, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, mode) DO UPDATE SET
      enabled = excluded.enabled, keywords_json = excluded.keywords_json, subreddits_json = excluded.subreddits_json,
      sources_json = excluded.sources_json, brand = excluded.brand, site_url = excluded.site_url,
      updated_at = excluded.updated_at`
  )
    .bind(
      owner,
      mode,
      next.enabled ? 1 : 0,
      JSON.stringify(next.keywords),
      JSON.stringify(next.subreddits),
      JSON.stringify(next.sources),
      next.brand,
      next.siteUrl,
      stamp
    )
    .run();
  return leadSettings(env, owner, mode);
}

/** @param {Env} env @param {string} owner @param {string} mode @param {{ status?: string, limit?: number }} [options] */
export async function listLeads(env, owner, mode, { status = "", limit = 100 } = {}) {
  const wanted = LEAD_STATUSES.includes(status) ? status : "";
  /** @type {D1Result<LeadRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM social_leads WHERE owner_email = ? AND mode = ? ${wanted ? "AND status = ?" : ""}
      ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'replied' THEN 1 ELSE 2 END, intent DESC, found_at DESC LIMIT ?`
  )
    .bind(owner, mode, ...(wanted ? [wanted] : []), Math.min(Math.max(Number(limit) || 100, 1), 200))
    .all();
  return (rows.results || []).map(leadView);
}

/** @param {Env} env @param {string} owner @param {string} mode */
export async function leadCounts(env, owner, mode) {
  /** @type {D1Result<{ status: string, n: number }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT status, COUNT(*) AS n FROM social_leads WHERE owner_email = ? AND mode = ? GROUP BY status`
  )
    .bind(owner, mode)
    .all();
  /** @type {Record<string, number>} */
  const counts = { new: 0, replied: 0, dismissed: 0 };
  for (const row of rows.results || []) counts[row.status] = Number(row.n) || 0;
  return counts;
}

/** @param {Env} env @param {string} owner @param {string} mode @param {{ status?: string, now?: number }} [options] */
export async function leadOverview(env, owner, mode, { status = "", now = Date.now() } = {}) {
  const [settings, leads, counts, found, scans] = await Promise.all([
    leadSettings(env, owner, mode),
    listLeads(env, owner, mode, { status }),
    leadCounts(env, owner, mode),
    usage(env, ownerScope(owner, mode), "lead", now),
    usage(env, ownerScope(owner, mode), "scan", now)
  ]);
  return {
    mode,
    settings,
    sources: sourceStatus(env),
    drafting: judgeEngine(env) ? "ai" : "template",
    today: {
      leads: found,
      leadsLimit: limitOf(env, "SOCIAL_LEADS_PER_DAY", SOCIAL_LEAD_LIMITS.leadsPerDay),
      scans,
      scansLimit: SOCIAL_LEAD_LIMITS.scansPerDay
    },
    counts,
    leads
  };
}

/** @param {Env} env @param {LeadOwnerAccess} access @param {unknown} id @param {{ status?: unknown, draft?: unknown }} [input] @param {{ now?: number }} [options] */
export async function updateLead(env, access, id, input = {}, { now = Date.now() } = {}) {
  const owner = access.ownerEmail;
  /** @type {LeadRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM social_leads WHERE id = ? AND owner_email = ?`)
    .bind(String(id || ""), owner)
    .first();
  if (!row) throw new SocialLeadError("Lead not found.", 404, "NOT_FOUND");
  await leadAccess(env, access, row.mode);
  const status = input.status === undefined ? row.status : String(input.status);
  if (!LEAD_STATUSES.includes(status))
    throw new SocialLeadError("status is new, replied or dismissed.", 400, "BAD_STATUS");
  const draft =
    typeof input.draft === "string" && input.draft.trim() ? input.draft.slice(0, 4000) : String(row.draft || "");
  const settings = await leadSettings(env, owner, row.mode);
  const brand = leadBrand(row.mode, settings);
  const warnings =
    draft === row.draft
      ? parseJson(row.warnings_json, [])
      : replyWarnings(draft, { source: row.source, brand, noLinks: parseJson(row.checks_json, []).includes(NO_LINKS) });
  await env.WAITLIST_DB.prepare(
    `UPDATE social_leads SET status = ?, draft = ?, warnings_json = ?, updated_at = ? WHERE id = ? AND owner_email = ?`
  )
    .bind(status, draft, JSON.stringify(warnings), new Date(now).toISOString(), row.id, owner)
    .run();
  /** @type {LeadRow | null} */
  const saved = await env.WAITLIST_DB.prepare(`SELECT * FROM social_leads WHERE id = ?`).bind(row.id).first();
  return leadView(/** @type {LeadRow} @description the row was just written */ (saved));
}

const NO_LINKS = "This community bans self-promotion: the draft has no links.";

/** @param {Env} env @param {LeadFetcher} fetcher @returns {Promise<string>} */
async function redditToken(env, fetcher) {
  const auth = btoa(`${String(env.REDDIT_CLIENT_ID).trim()}:${String(env.REDDIT_CLIENT_SECRET).trim()}`);
  const response = await fetcher(REDDIT_TOKEN_URL, {
    method: "POST",
    headers: {
      authorization: `Basic ${auth}`,
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": redditAgent(env)
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) throw new Error(`Reddit sign-in answered ${response.status}`);
  return payload.access_token;
}

/** @param {Env} env */
const redditAgent = (env) =>
  cleanText(env.REDDIT_USER_AGENT || "", 200) || "web:seofixkit-lead-finder:1.0 (read-only search)";

/** @param {Env} env @param {LeadFetcher} fetcher @param {string} token @param {string} path @returns {Promise<any>} */
async function redditGet(env, fetcher, token, path) {
  const response = await fetcher(`${REDDIT_API}${path}`, {
    method: "GET",
    headers: { authorization: `Bearer ${token}`, "user-agent": redditAgent(env), accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Reddit answered ${response.status}`);
  return response.json();
}

/** @param {any} payload Reddit's search listing @param {string} keyword @returns {FoundPost[]} */
function redditPosts(payload, keyword) {
  return (payload?.data?.children || [])
    .map((/** @type {any} */ child) => child?.data)
    .filter(
      (/** @type {any} */ post) =>
        post?.id && !post.over_18 && !post.locked && !post.stickied && post.author !== "[deleted]"
    )
    .map((/** @type {any} */ post) => ({
      source: "reddit",
      postId: String(post.id).toLowerCase(),
      url: `https://www.reddit.com${String(post.permalink || "").startsWith("/") ? post.permalink : `/comments/${post.id}/`}`,
      title: cleanText(post.title, 300),
      body: cleanText(post.selftext, 4000),
      author: cleanText(post.author, 40),
      community: cleanText(post.subreddit, 40),
      postedAt: post.created_utc ? new Date(Number(post.created_utc) * 1000).toISOString() : null,
      links: post.is_self ? [] : [String(post.url || "")],
      keyword
    }));
}

/** @typedef {Awaited<ReturnType<typeof leadSettings>>} LeadSettings */

/** @param {Env} env @param {LeadSettings} settings @param {{ fetcher: LeadFetcher, now: number, budget: SearchBudget }} run */
async function searchReddit(env, settings, { fetcher, now, budget }) {
  const token = await redditToken(env, fetcher);
  budget.reddit -= 1;
  /** @type {FoundPost[]} */
  const found = [];
  const where = settings.subreddits.length
    ? `/r/${settings.subreddits.map(encodeURIComponent).join("+")}/search`
    : "/search";
  for (const keyword of settings.keywords) {
    if (budget.reddit <= 0) break;
    const query = new URLSearchParams({
      q: keyword,
      sort: "new",
      t: "week",
      limit: String(SOCIAL_LEAD_LIMITS.perSearch),
      type: "link",
      raw_json: "1",
      ...(settings.subreddits.length ? { restrict_sr: "1" } : {})
    });
    budget.reddit -= 1;
    found.push(...redditPosts(await redditGet(env, fetcher, token, `${where}?${query}`), keyword));
  }
  await addUsage(env, "*", "reddit-call", settings.keywords.length + 1, now);
  return { posts: found, token };
}

/** @param {Env} env @param {LeadSettings} settings @param {{ fetcher: LeadFetcher, now: number, budget: SearchBudget, allowance?: SpendAllowance | null }} run @returns {Promise<FoundPost[]>} */
async function searchX(env, settings, { fetcher, now, budget, allowance }) {
  const query = xSearchQuery(settings.keywords);
  const max = Math.min(100, Math.max(10, budget.x));
  if (!query || budget.x < 10) return [];
  const held = max * X_POST_READ_USD;
  if (allowance && !(await allowance.take(held, "x")))
    throw new SocialLeadError(
      "This month's data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  /** @type {any} */
  let payload;
  try {
    const params = new URLSearchParams({
      query,
      max_results: String(max),
      "tweet.fields": "created_at,author_id,entities,lang",
      expansions: "author_id",
      "user.fields": "username"
    });
    const response = await fetcher(`${X_SEARCH_URL}?${params}`, {
      method: "GET",
      headers: { authorization: `Bearer ${String(env.X_BEARER_TOKEN).trim()}`, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`X answered ${response.status}`);
  } catch (error) {
    if (allowance) allowance.refund(held, "x");
    throw error;
  }
  /** @type {any[]} */
  const posts = Array.isArray(payload?.data) ? payload.data : [];
  if (allowance) {
    allowance.refund(held, "x");
    if (posts.length) await allowance.take(posts.length * X_POST_READ_USD, "x");
  }
  budget.x -= posts.length;
  await addUsage(env, budget.scope, "x-post", posts.length, now);
  const users = new Map(
    (payload?.includes?.users || []).map((/** @type {{ id: string, username: string }} */ user) => [
      user.id,
      user.username
    ])
  );
  /** @param {string} text */
  const keywordOf = (text) =>
    settings.keywords.find((keyword) => text.toLowerCase().includes(keyword.toLowerCase())) || settings.keywords[0];
  return posts
    .filter((post) => post?.id && /^\d+$/.test(String(post.id)))
    .map((post) => {
      const username = cleanText(users.get(post.author_id) || "i", 15);
      const text = cleanText(post.text, 4000);
      return {
        source: "x",
        postId: String(post.id),
        url: `https://x.com/${username}/status/${post.id}`,
        title: "",
        body: text,
        author: username,
        community: "",
        postedAt: post.created_at || null,
        links: (post.entities?.urls || []).map(
          (/** @type {{ expanded_url?: string, url?: string }} */ item) => item.expanded_url || item.url || ""
        ),
        keyword: keywordOf(text)
      };
    });
}

/** @param {Env} env @param {string} owner @param {string} mode @param {FoundPost[]} posts */
async function unseen(env, owner, mode, posts) {
  const unique = [...new Map(posts.map((post) => [`${post.source}:${post.postId}`, post])).values()];
  const seen = new Set();
  for (let start = 0; start < unique.length; start += 40) {
    const chunk = unique.slice(start, start + 40);
    /** @type {D1Result<{ source: string, post_id: string }>} */
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT source, post_id FROM social_lead_seen WHERE owner_email = ? AND mode = ? AND (${chunk
        .map(() => "(source = ? AND post_id = ?)")
        .join(" OR ")})`
    )
      .bind(owner, mode, ...chunk.flatMap((post) => [post.source, post.postId]))
      .all();
    for (const row of rows.results || []) seen.add(`${row.source}:${row.post_id}`);
  }
  return unique.filter((post) => !seen.has(`${post.source}:${post.postId}`));
}

/** @param {Env} env @param {string} owner @param {string} mode @param {FoundPost[]} posts @param {number} now */
async function markSeen(env, owner, mode, posts, now) {
  if (!posts.length) return;
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.batch(
    posts.map((post) =>
      env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO social_lead_seen (owner_email, mode, source, post_id, seen_at) VALUES (?, ?, ?, ?, ?)`
      ).bind(owner, mode, post.source, post.postId, stamp)
    )
  );
}

/** @param {Env} env @param {string} owner @param {string} mode @param {FoundPost} post @param {number} now */
async function insertLead(env, owner, mode, post, now) {
  const site = siteFromText(`${post.title}\n${post.body}`, post.links || []);
  const checked = site ? publicUrlStatus(site) : null;
  const siteUrl = checked?.ok ? checked.url : "";
  const intent = intentScore({ title: post.title, body: post.body, site: siteUrl });
  const id = crypto.randomUUID();
  const stamp = new Date(now).toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO social_leads (id, owner_email, mode, source, post_id, url, title, body, author, community,
      posted_at, keyword, intent, intent_reasons_json, site_url, audit_status, draft_status, status, found_at,
      updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'new', ?, ?)`
  )
    .bind(
      id,
      owner,
      mode,
      post.source,
      post.postId,
      post.url,
      post.title || "",
      post.body || "",
      post.author || "",
      post.community || "",
      post.postedAt || null,
      cleanText(post.keyword || "", 80),
      intent.score,
      JSON.stringify(intent.reasons),
      siteUrl,
      siteUrl ? "queued" : "none",
      stamp,
      stamp
    )
    .run();
  return Number(result?.meta?.changes || 0) === 1 ? { id, intent: intent.score } : null;
}

/** @param {Env} env @param {string[]} ids @param {LeadRunOptions} options */
async function dispatch(env, ids, options) {
  if (!ids.length) return;
  if (env.AUDIT_QUEUE?.sendBatch) {
    await env.AUDIT_QUEUE.sendBatch(ids.map((id) => ({ body: { kind: "social-lead", id } })));
    return;
  }
  for (const id of ids) await processLead(env, id, options).catch((error) => console.error("social lead", error));
}

/** @param {Env} env @param {LeadOwnerAccess} access @param {string} mode @param {LeadRunOptions} [options] */
export async function scanLeads(env, access, mode, options = {}) {
  const { fetcher = safeFetch, now = Date.now(), manual = true } = options;
  const owner = access.ownerEmail;
  const { plan } = await leadAccess(env, access, mode);
  const settings = await leadSettings(env, owner, mode);
  if (!settings.keywords.length) throw new SocialLeadError("Add at least one keyword first.", 400, "NO_KEYWORDS");
  const scope = ownerScope(owner, mode);
  if (manual && (await usage(env, scope, "scan", now)) >= SOCIAL_LEAD_LIMITS.scansPerDay)
    throw new SocialLeadError(
      `You can scan ${SOCIAL_LEAD_LIMITS.scansPerDay} times a day. Try again tomorrow.`,
      429,
      "DAILY_LIMIT"
    );
  const room =
    limitOf(env, "SOCIAL_LEADS_PER_DAY", SOCIAL_LEAD_LIMITS.leadsPerDay) - (await usage(env, scope, "lead", now));
  const status = sourceStatus(env);
  const budget = {
    reddit: SOCIAL_LEAD_LIMITS.redditCallsPerDay - (await usage(env, "*", "reddit-call", now)),
    x: xPostsPerDay(plan) - (await usage(env, scope, "x-post", now)),
    scope
  };
  /** @type {{ sources: { reddit?: number | string, x?: number | string }, fetched: number, fresh: number, leads: number, skippedLowIntent: number, overDailyCap: number }} */
  const result = { sources: {}, fetched: 0, fresh: 0, leads: 0, skippedLowIntent: 0, overDailyCap: 0 };
  /** @type {FoundPost[]} */
  const posts = [];
  let redditBearer = "";
  if (settings.sources.includes("reddit") && status.reddit.on && budget.reddit > settings.keywords.length) {
    try {
      const found = await searchReddit(env, settings, { fetcher, now, budget });
      redditBearer = found.token;
      posts.push(...found.posts);
      result.sources.reddit = found.posts.length;
    } catch (error) {
      result.sources.reddit = `failed: ${cleanText(/** @type {Error | undefined} */ (error)?.message, 120)}`;
    }
  }
  if (settings.sources.includes("x") && status.x.on && budget.x < 10) {
    result.sources.x = "daily limit reached";
  } else if (settings.sources.includes("x") && status.x.on) {
    const allowance = await monthlyAllowance(env, owner, plan, now);
    try {
      const found = await searchX(env, settings, { fetcher, now, budget, allowance });
      posts.push(...found);
      result.sources.x = found.length;
    } catch (error) {
      if (error instanceof SocialLeadError) throw error;
      result.sources.x = `failed: ${cleanText(/** @type {Error | undefined} */ (error)?.message, 120)}`;
    } finally {
      await recordSpend(env, owner, "x-api-social-leads", allowance, now);
    }
  }
  result.fetched = posts.length;
  const fresh = await unseen(env, owner, mode, posts);
  result.fresh = fresh.length;
  const scored = fresh
    .map((post) => ({
      post,
      score: intentScore({
        title: post.title,
        body: post.body,
        site: siteFromText(`${post.title}\n${post.body}`, post.links || [])
      }).score
    }))
    .sort((a, b) => b.score - a.score);
  /** @type {string[]} */
  const kept = [];
  /** @type {FoundPost[]} */
  const seen = [];
  for (const { post, score } of scored) {
    if (score < MIN_INTENT) {
      result.skippedLowIntent += 1;
      seen.push(post);
      continue;
    }
    if (kept.length >= Math.max(0, room)) {
      result.overDailyCap += 1;
      continue;
    }
    const inserted = await insertLead(env, owner, mode, post, now);
    seen.push(post);
    if (inserted) kept.push(inserted.id);
  }
  await markSeen(env, owner, mode, seen, now);
  result.leads = kept.length;
  await addUsage(env, scope, "lead", kept.length, now);
  if (manual) await addUsage(env, scope, "scan", 1, now);
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO social_lead_settings (owner_email, mode, enabled, keywords_json, subreddits_json, sources_json, brand,
      site_url, updated_at, last_scan_at, last_scan_json) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(owner_email, mode) DO UPDATE SET last_scan_at = excluded.last_scan_at,
      last_scan_json = excluded.last_scan_json`
  )
    .bind(
      owner,
      mode,
      JSON.stringify(settings.keywords),
      JSON.stringify(settings.subreddits),
      JSON.stringify(settings.sources),
      settings.brand,
      settings.siteUrl,
      stamp,
      stamp,
      JSON.stringify(result)
    )
    .run();
  await dispatch(env, kept, { ...options, redditBearer, plan });
  return result;
}

/** @param {Env} env @param {LeadOwnerAccess} access @param {string} mode @param {{ url?: unknown, text?: unknown, siteUrl?: unknown, site_url?: unknown, title?: unknown, author?: unknown }} [input] @param {LeadRunOptions} [options] */
export async function addManualLead(env, access, mode, input = {}, options = {}) {
  const { now = Date.now() } = options;
  const owner = access.ownerEmail;
  const { plan } = await leadAccess(env, access, mode);
  const thread = threadFromUrl(input.url);
  if (!thread)
    throw new SocialLeadError(
      "Paste the link to a Reddit post (reddit.com/r/…/comments/…) or an X post (x.com/…/status/…).",
      400,
      "BAD_THREAD_URL"
    );
  const text = cleanText(input.text, 4000);
  if (text.length < 10) throw new SocialLeadError("Paste what they asked, so the draft can answer it.", 400, "NO_TEXT");
  const scope = ownerScope(owner, mode);
  if ((await usage(env, scope, "manual", now)) >= SOCIAL_LEAD_LIMITS.manualPerDay)
    throw new SocialLeadError(
      `You can add ${SOCIAL_LEAD_LIMITS.manualPerDay} leads by hand a day. Try again tomorrow.`,
      429,
      "DAILY_LIMIT"
    );
  const given = String(input.siteUrl ?? input.site_url ?? "").trim();
  /** @type {FoundPost} */
  const post = {
    source: thread.source,
    postId: thread.postId,
    url: thread.url,
    title: cleanText(input.title, 300),
    body: text,
    author: cleanText(input.author || thread.author || "", 40),
    community: thread.community || "",
    postedAt: null,
    links: given ? [given] : [],
    keyword: ""
  };
  const inserted = await insertLead(env, owner, mode, post, now);
  if (!inserted) {
    /** @type {LeadRow | null} */
    const existing = await env.WAITLIST_DB.prepare(
      `SELECT * FROM social_leads WHERE owner_email = ? AND mode = ? AND source = ? AND post_id = ?`
    )
      .bind(owner, mode, thread.source, thread.postId)
      .first();
    return { lead: leadView(/** @type {LeadRow} @description the row was just written */ (existing)), duplicate: true };
  }
  await markSeen(env, owner, mode, [post], now);
  await addUsage(env, scope, "manual", 1, now);
  await dispatch(env, [inserted.id], { ...options, plan });
  /** @type {LeadRow | null} */
  const saved = await env.WAITLIST_DB.prepare(`SELECT * FROM social_leads WHERE id = ?`).bind(inserted.id).first();
  return { lead: leadView(/** @type {LeadRow} @description the row was just written */ (saved)), duplicate: false };
}

const publicCheck = () => import("../routes/public-check.js");
/** @type {MiniAuditRunner} */
const engineAudit = (url, env, options) =>
  import("../routes/audits.js").then(({ auditUrl }) => auditUrl(url, env, options));
/** @param {Env} env @param {string} url @param {string} tool */
const toolInspect = (env, url, tool) => import("../routes/live-tools.js").then((mod) => mod.inspectUrl(env, url, tool));

/** @param {Env} env @param {string} url @param {LeadRunOptions} [options] */
export async function miniAudit(env, url, options = {}) {
  const {
    audit = engineAudit,
    inspect = toolInspect,
    isPrivate = resolvesToPrivateAddress,
    appOrigin = "https://seofixkit.com"
  } = options;
  const host = new URL(url).hostname;
  if (await isPrivate(host)) return { status: "failed", findings: [], via: "" };
  const checked = await pageCheckFindings(env, url, audit, appOrigin).catch(() => null);
  if (checked?.findings.length) return checked;
  try {
    const data = await inspect(env, url, "ai-crawler-checker");
    const robots = data?.robotsTxt
      ? robotsAccess({ ok: true, body: data.robotsTxt, url: new URL("/robots.txt", data.finalUrl || url).href }, url)
      : null;
    return { status: "done", findings: toolFindings(data, robots), via: "free-tools" };
  } catch {
    return { status: "failed", findings: [], via: "" };
  }
}

/** @param {Env} env @param {string} url @param {MiniAuditRunner} audit @param {string} appOrigin */
async function pageCheckFindings(env, url, audit, appOrigin) {
  const { auditWhenBrowserFrees, buildPublicCheckResponse } = await publicCheck();
  const report = await auditWhenBrowserFrees(() => audit(url, env, { maxPages: 1, appOrigin }), [5000]);
  return {
    status: "done",
    findings: leadFindings(buildPublicCheckResponse(report, { teaser: false })),
    via: "page-check",
    score: report?.score ?? null
  };
}

/** @param {Env} env @param {string} community @param {{ fetcher: LeadFetcher, redditBearer?: string }} run @returns {Promise<{ short_name: string, description: string }[]>} */
async function subredditRules(env, community, { fetcher, redditBearer }) {
  if (!community || !sourceStatus(env).reddit.on) return [];
  try {
    const token = redditBearer || (await redditToken(env, fetcher));
    const payload = await redditGet(env, fetcher, token, `/r/${encodeURIComponent(community)}/about/rules?raw_json=1`);
    return (payload?.rules || []).map((/** @type {{ short_name?: unknown, description?: unknown }} */ rule) => ({
      short_name: cleanText(rule.short_name, 120),
      description: cleanText(rule.description, 400)
    }));
  } catch {
    return [];
  }
}

/** @param {Env} env @param {{ mode: string, plan: string, owner: string, brand: import("../../shared/social-leads.js").ReplyBrand, lead: { source: string, community: string, title: string, body: string, siteUrl: string }, findings: import("../../shared/social-leads.js").LeadFinding[], rules: { short_name: string, description: string }[], noLinks: boolean, fetcher: LeadFetcher, now: number }} draft */
async function draftReply(env, { mode, plan, owner, brand, lead, findings, rules, noLinks, fetcher, now }) {
  const judge = judgeEngine(env);
  if (!judge) return { reply: templateReply({ mode, brand, lead, findings, noLinks }), checks: [], via: "template" };
  const allowance = plan && plan !== "founder" ? await monthlyAllowance(env, owner, plan, now) : null;
  try {
    const text = await askJudge(
      env,
      judge,
      leadReplyPrompt({ mode, brand, lead, findings, rules, noLinks }),
      fetcher,
      allowance ? { allowance } : {}
    );
    const parsed = parseForumReply(text);
    if (!parsed) return { reply: templateReply({ mode, brand, lead, findings, noLinks }), checks: [], via: "template" };
    return { reply: finishReply(parsed.reply, { mode, brand, noLinks }), checks: parsed.checks, via: "ai" };
  } catch {
    return { reply: templateReply({ mode, brand, lead, findings, noLinks }), checks: [], via: "template" };
  } finally {
    if (allowance) await recordSpend(env, owner, `${judge.key}-social-leads`, allowance, now);
  }
}

/** @param {Env} env @param {string} id @param {LeadRunOptions} [options] */
export async function processLead(env, id, options = {}) {
  const { fetcher = safeFetch, now = Date.now() } = options;
  const stale = new Date(now - STUCK_MS).toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE social_leads SET draft_status = 'working', updated_at = ? WHERE id = ? AND (draft_status = 'queued' OR
      (draft_status = 'working' AND updated_at < ?))`
  )
    .bind(new Date(now).toISOString(), String(id || ""), stale)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return null;
  /** @type {LeadRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM social_leads WHERE id = ?`).bind(id).first();
  if (!row) return null;
  const mode = row.mode;
  const settings = await leadSettings(env, row.owner_email, mode);
  const brand = leadBrand(mode, settings);
  const plan =
    options.plan ||
    (mode === "dogfood" ? "founder" : await paidPlanKey(env, row.owner_email, "").catch(() => "")) ||
    "";
  let findings = parseJson(row.findings_json, []);
  let auditStatus = row.audit_status;
  if (row.site_url && auditStatus === "queued") {
    const audited = await miniAudit(env, row.site_url, options);
    findings = audited.findings;
    auditStatus = audited.status;
  }
  const rules = row.source === "reddit" ? await subredditRules(env, row.community, { ...options, fetcher }) : [];
  const noLinks = selfPromoBanned(rules);
  const lead = {
    source: row.source,
    community: row.community,
    title: row.title,
    body: row.body,
    siteUrl: row.site_url
  };
  const drafted = await draftReply(env, {
    mode,
    plan,
    owner: row.owner_email,
    brand,
    lead,
    findings,
    rules,
    noLinks,
    fetcher,
    now
  });
  const checks = [...(noLinks ? [NO_LINKS] : []), ...drafted.checks].slice(0, 4);
  const warnings = replyWarnings(drafted.reply, { source: row.source, brand, noLinks });
  await env.WAITLIST_DB.prepare(
    `UPDATE social_leads SET audit_status = ?, findings_json = ?, draft = ?, draft_status = 'ready', checks_json = ?,
      warnings_json = ?, updated_at = ? WHERE id = ?`
  )
    .bind(
      auditStatus,
      JSON.stringify(findings),
      drafted.reply,
      JSON.stringify(checks),
      JSON.stringify(warnings),
      new Date(now).toISOString(),
      id
    )
    .run();
  return leadView(
    /** @type {LeadRow} @description the row was just written */ (
      await env.WAITLIST_DB.prepare(`SELECT * FROM social_leads WHERE id = ?`).bind(id).first()
    )
  );
}

/** @param {Env} env @param {{ owner_email: string, mode: string }} row @returns {Promise<LeadOwnerAccess | null>} */
async function ownerAccess(env, row) {
  if (row.mode === "dogfood") {
    const { founderEmail } = await import("./own-brand-visibility.js");
    const founder = await founderEmail(env).catch(() => "");
    return founder && founder === row.owner_email
      ? { ownerEmail: row.owner_email, accessMode: "founder-override" }
      : null;
  }
  return { ownerEmail: row.owner_email, accessMode: "" };
}

/** @param {Env} env @param {LeadRunOptions} [options] */
export async function runSocialLeadScans(env, options = {}) {
  if (!env?.WAITLIST_DB) return { scanned: 0, drafted: 0 };
  const { now = Date.now() } = options;
  const status = sourceStatus(env);
  let scanned = 0;
  if (status.reddit.on || status.x.on) {
    /** @type {D1Result<{ owner_email: string, mode: string }>} */
    const due = await env.WAITLIST_DB.prepare(
      `SELECT owner_email, mode FROM social_lead_settings WHERE enabled = 1 AND (last_scan_at IS NULL OR last_scan_at
        < ?) ORDER BY COALESCE(last_scan_at, '') LIMIT ?`
    )
      .bind(new Date(now - SCAN_EVERY_MS).toISOString(), SOCIAL_LEAD_LIMITS.dueOwnersPerRun)
      .all();
    for (const row of due.results || []) {
      const access = await ownerAccess(env, row);
      try {
        if (!access) throw new SocialLeadError("Not the owner account.", 403, "OWNER_ONLY");
        await scanLeads(env, access, row.mode, { ...options, manual: false });
        scanned += 1;
      } catch (error) {
        await env.WAITLIST_DB.prepare(
          `UPDATE social_lead_settings SET last_scan_at = ?, last_scan_json = ? WHERE owner_email = ? AND mode = ?`
        )
          .bind(
            new Date(now).toISOString(),
            JSON.stringify({ error: cleanText(/** @type {Error | undefined} */ (error)?.message, 200) }),
            row.owner_email,
            row.mode
          )
          .run();
      }
    }
  }
  /** @type {D1Result<{ id: string }>} */
  const stuck = await env.WAITLIST_DB.prepare(
    `SELECT id FROM social_leads WHERE draft_status IN ('queued', 'working') AND updated_at < ? ORDER BY updated_at
      LIMIT 5`
  )
    .bind(new Date(now - STUCK_MS).toISOString())
    .all();
  let drafted = 0;
  for (const row of stuck.results || []) {
    await env.WAITLIST_DB.prepare(`UPDATE social_leads SET draft_status = 'queued' WHERE id = ?`).bind(row.id).run();
    if (await processLead(env, row.id, options).catch(() => null)) drafted += 1;
  }
  await env.WAITLIST_DB.prepare(`DELETE FROM social_lead_seen WHERE seen_at < ?`)
    .bind(new Date(now - 90 * DAY_MS).toISOString())
    .run();
  await env.WAITLIST_DB.prepare(`DELETE FROM social_lead_usage WHERE day < ?`)
    .bind(today(now - 30 * DAY_MS))
    .run();
  return { scanned, drafted };
}
