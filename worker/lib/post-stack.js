import { vendorCallBilled } from "../../shared/spend-budget.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { hostKey } from "../../shared/search-data.js";
import {
  CHECK_AFTER_DAYS,
  LIVE_LABELS,
  PUBLISHABLE_CHANNELS,
  POST_STACK_SCHEMA,
  POST_STATUSES,
  channelById,
  cleanKeyword,
  cleanSubreddit,
  composeUrl,
  draftWarnings,
  duplicatePairs,
  gistFileName,
  keywordCandidates,
  livePostVerdict,
  nextStep,
  pickChannels,
  postStackPrompt,
  postUrlFits,
  seenInGoogle,
  stackGuard,
  targetFor,
  trackedLink
} from "../../shared/post-stack.js";
import { cleanText } from "../../shared/text.js";
import { submitUrlsToBing } from "./bing-webmaster.js";
import { publishToChannel } from "./post-publish.js";
import { brandFor, politeFetcher } from "./link-outreach.js";
import { runBounded } from "./bounded.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {import("../../shared/post-stack.js").PostChannel} PostChannel */
/** @typedef {import("../../shared/post-stack.js").PostStackReport} PostStackReport */
/** @typedef {{ url?: string, title?: string, h1s?: string[], description?: string, bodyText?: string, rendered?: { description?: string, bodyText?: string } }} StackReportPage */
/** @typedef {{ id?: string, url?: string, rankTracking?: PostStackReport["rankTracking"], pages?: StackReportPage[] }} StackReport The saved audit report fields a post stack reads */
/** @typedef {{ id: string, keyword: string, target_url: string, subreddit: string, created_at: string }} StackRow A post_stacks row */
/** @typedef {{ stack_id: string, channel: string, position: number, title: string, body: string, warnings_json: string, status: string, post_url: string, posted_at: string | null, live_status: string | null, live_checked_at: string | null, updated_at: string }} StackPostRow A post_stack_posts row */
/** @typedef {{ stack_id: string, channel: string, post_url: string, live_status: string | null, site_domain: string }} CheckRow */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} StackFetcher */
/** @typedef {(hostname: string) => Promise<boolean>} AddressResolver */
/** @typedef {{ fetcher?: StackFetcher, privateAddressResolver?: AddressResolver, now?: number }} CheckOptions */

export const POST_STACK_COST_USD = 0.05;
const DAY_MS = 86_400_000;
const MAX_STACKS = 60;
const LIVE_CHECKS = 40;

export class PostStackError extends Error {
  /** @param {string} message @param {number} status @param {string} code @param {Record<string, unknown>} [extra] */
  constructor(message, status, code, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** @param {StackReport | undefined} report */
const siteOf = (report) => registrableDomain(report?.url || "");

/** @param {Env} env @param {string} ownerEmail @param {string | undefined} url @param {string} site */
async function searchConsoleProperty(env, ownerEmail, url, site) {
  const href = /** @type {string} URL.canParse reads a missing url as "undefined", which never parses */ (url);
  const host = URL.canParse(href) ? hostKey(new URL(href).hostname) : "";
  const row = host
    ? await /** @type {Promise<{ gsc_site_url: string } | null>} */ (
        env.WAITLIST_DB.prepare(
          `SELECT gsc_site_url FROM google_site_links WHERE owner_email = ? AND target_host = ? AND gsc_site_url != '' LIMIT 1`
        )
          .bind(ownerEmail, host)
          .first()
      ).catch(() => null)
    : null;
  return row?.gsc_site_url || `sc-domain:${site}`;
}

/** @param {StackPostRow} row @param {StackRow} stack @param {unknown} google @param {number} now */
function postRow(row, stack, google, now) {
  const post = {
    channel: row.channel,
    label: channelById(row.channel)?.label || row.channel,
    title: row.title,
    body: row.body,
    status: row.status,
    postUrl: row.post_url,
    postedAt: row.posted_at,
    liveStatus: row.live_status || null,
    liveLabel: row.live_status
      ? /** @type {Readonly<Record<string, string | undefined>>} */ (LIVE_LABELS)[row.live_status] || row.live_status
      : "",
    liveCheckedAt: row.live_checked_at,
    google: google || null
  };
  const channel = channelById(row.channel);
  return {
    ...post,
    link: trackedLink(stack.target_url, row.channel),
    linkInBio: channel?.link === "bio",
    indexing: channel?.indexing || "",
    composeUrl: composeUrl(row.channel, {
      body: row.body,
      title: row.title,
      url: trackedLink(stack.target_url, row.channel),
      subreddit: stack.subreddit
    }),
    fileName: row.channel === "github_gist" ? gistFileName(stack.keyword) : "",
    publishable: PUBLISHABLE_CHANNELS.includes(row.channel),
    warnings: parseJson(row.warnings_json, []),
    next: nextStep(post, now)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {string[]} keywords @param {number} now */
async function snapshotsFor(env, ownerEmail, site, keywords, now) {
  if (!keywords.length) return [];
  const since = new Date(now - 120 * DAY_MS).toISOString();
  const marks = keywords.map(() => "?").join(", ");
  const result = await /** @type {Promise<D1Result<{ keyword: string, checked_at: string, results_json: string }>>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT keyword, checked_at, results_json FROM serp_snapshots WHERE owner_email = ? AND site_domain = ?
      AND checked_at >= ? AND keyword IN (${marks}) ORDER BY checked_at DESC LIMIT 2000`
    )
      .bind(ownerEmail, site, since, ...keywords)
      .all()
  ).catch(() => ({ results: [] }));
  return (result.results || []).map((row) => ({
    keyword: row.keyword,
    checkedAt: row.checked_at,
    results: parseJson(row.results_json, [])
  }));
}

/** @param {Env} env @param {string} ownerEmail @param {string} site */
async function stackRows(env, ownerEmail, site) {
  /** @type {D1Result<StackRow>} */
  const stacks = await env.WAITLIST_DB.prepare(
    `SELECT id, keyword, target_url, subreddit, created_at FROM post_stacks WHERE owner_email = ? AND site_domain = ?
      ORDER BY created_at DESC LIMIT ?`
  )
    .bind(ownerEmail, site, MAX_STACKS)
    .all();
  const rows = stacks.results || [];
  if (!rows.length) return { stacks: [], posts: [] };
  /** @type {D1Result<StackPostRow>} */
  const posts = await env.WAITLIST_DB.prepare(
    `SELECT p.* FROM post_stack_posts p JOIN post_stacks s ON s.id = p.stack_id
      WHERE s.owner_email = ? AND s.site_domain = ? ORDER BY p.position`
  )
    .bind(ownerEmail, site)
    .all();
  return { stacks: rows, posts: posts.results || [] };
}

/** @param {Env} env @param {string} ownerEmail @param {StackReport | undefined} report @param {{ now?: number }} [options] */
export async function postStacksFor(env, ownerEmail, report, { now = Date.now() } = {}) {
  const site = siteOf(report);
  if (!site) return { status: "empty", site: "", stacks: [], candidates: [] };
  const { stacks, posts } = await stackRows(env, ownerEmail, site);
  const keywords = [...new Set(stacks.map((row) => row.keyword))];
  const snapshots = await snapshotsFor(env, ownerEmail, site, keywords, now);
  const made = new Set(keywords);
  const out = stacks.map((stack) => {
    const own = posts.filter((row) => row.stack_id === stack.id);
    const google = seenInGoogle(
      own.map((row) => ({ channel: row.channel, postUrl: row.post_url })),
      snapshots.filter((snap) => snap.keyword === stack.keyword)
    );
    const items = own.map((row) => postRow(row, stack, google.get(row.channel), now));
    return {
      id: stack.id,
      keyword: stack.keyword,
      targetUrl: stack.target_url,
      subreddit: stack.subreddit,
      createdAt: stack.created_at,
      checkAfter: new Date(Date.parse(stack.created_at) + CHECK_AFTER_DAYS * DAY_MS).toISOString(),
      posts: items,
      summary: {
        posted: items.filter((row) => row.status === "posted").length,
        live: items.filter((row) => row.liveStatus === "live").length,
        inGoogle: items.filter((row) => row.google).length,
        total: items.filter((row) => row.status !== "skipped").length
      }
    };
  });
  const guard = stackGuard(
    stacks.map((row) => ({ keyword: row.keyword, createdAt: row.created_at })),
    "_",
    now
  );
  return {
    status: "ready",
    site,
    searchConsoleProperty: await searchConsoleProperty(env, ownerEmail, report?.url, site),
    brand: brandFor(report),
    stacks: out,
    candidates: keywordCandidates(report).filter((row) => !made.has(row.keyword)),
    weeklyLimitReached: guard.code === "WEEKLY_LIMIT",
    summary: {
      stacks: out.length,
      posted: out.reduce((sum, row) => sum + row.summary.posted, 0),
      live: out.reduce((sum, row) => sum + row.summary.live, 0),
      inGoogle: out.reduce((sum, row) => sum + row.summary.inGoogle, 0)
    }
  };
}

/** @param {Env} env @param {StackFetcher} unmetered @param {string} prompt */
async function writeDrafts(env, unmetered, prompt) {
  const fetcher = meteredAiFetch(env, "post-stack", unmetered, { charged: true });
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  const response = await fetcher("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      output_config: { effort: "low", format: { type: "json_schema", schema: POST_STACK_SCHEMA } },
      messages: [{ role: "user", content: prompt }]
    }),
    signal: AbortSignal.timeout(90_000)
  });
  if (!response.ok) return { posts: null, billed: false };
  const payload = await response.json().catch(() => null);
  const text =
    (payload?.content || []).find((/** @type {{ type?: string, text?: string }} */ block) => block.type === "text")
      ?.text || "";
  return { posts: parseJson(text, null)?.posts || null, billed: true };
}

/** @param {Env} env @param {{ ownerEmail: string, accessMode: unknown, report: StackReport | undefined, keyword: unknown, targetUrl?: unknown, channels: unknown, subreddit?: unknown }} input @param {{ fetcher?: StackFetcher, now?: number, id?: string }} [options] */
export async function createPostStack(
  env,
  { ownerEmail, accessMode, report, keyword, targetUrl = "", channels, subreddit = "" },
  { fetcher = safeFetch, now = Date.now(), id = crypto.randomUUID() } = {}
) {
  const site = siteOf(report);
  const key = cleanKeyword(keyword);
  if (!site) throw new PostStackError("This report has no site.", 400, "NO_SITE");
  if (!key) throw new PostStackError("Pass the keyword the posts are for.", 400, "BAD_KEYWORD");
  if (!env?.AI_VISIBILITY_ANTHROPIC_API_KEY)
    throw new PostStackError("Post stack drafts aren't switched on yet.", 503, "POST_STACK_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new PostStackError(
      "Post stacks come with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const { stacks } = await stackRows(env, ownerEmail, site);
  const guard = stackGuard(
    stacks.map((row) => ({ keyword: row.keyword, createdAt: row.created_at })),
    key,
    now
  );
  if (!guard.ok)
    throw new PostStackError(
      /** @type {string} stackGuard sets reason and code whenever ok is false */ (guard.reason),
      429,
      /** @type {string} */ (guard.code),
      { retryAt: guard.retryAt }
    );
  const picked = pickChannels(channels);
  if (!picked.length) throw new PostStackError("Pick at least one channel.", 400, "NO_CHANNELS");
  const target = targetFor(report, key, targetUrl);
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(POST_STACK_COST_USD)))
    throw new PostStackError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const page = (report?.pages || []).find((row) => row.url === target) || (report?.pages || [])[0] || {};
  const brand = brandFor(report);
  const links = Object.fromEntries(picked.map((channel) => [channel, trackedLink(target, channel)]));
  /** @type {{ channel?: unknown, title?: unknown, body?: unknown }[] | null} */
  let drafts;
  try {
    const written = await writeDrafts(
      env,
      fetcher,
      postStackPrompt({
        keyword: key,
        brand,
        site,
        targetUrl: target,
        pageSummary: cleanText(page.description || page.rendered?.description || page.title || "", 400),
        channels: picked,
        links
      })
    );
    if (!written.billed) allowance.refund(POST_STACK_COST_USD);
    drafts = written.posts;
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(POST_STACK_COST_USD);
    throw error;
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-post-stack", allowance, now);
  }
  const posts = picked
    .map((channel) => {
      const draft = (drafts || []).find((row) => row?.channel === channel);
      if (!draft?.body) return null;
      const max = /** @type {PostChannel} pickChannels keeps known channel ids only */ (channelById(channel)).maxChars;
      return { channel, title: cleanText(draft.title, 140), body: String(draft.body).slice(0, max + 500) };
    })
    .filter((post) => post !== null);
  if (!posts.length) throw new PostStackError("The writer didn't return usable posts. Try again.", 502, "DRAFT_FAILED");
  const pageText = cleanText(page.bodyText || page.rendered?.bodyText || "", 20_000);
  const duplicates = duplicatePairs(posts, pageText);
  const stamp = new Date(now).toISOString();
  const statements = [
    env.WAITLIST_DB.prepare(
      `INSERT INTO post_stacks (id, owner_email, site_domain, keyword, target_url, subreddit, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, ownerEmail, site, key, target, cleanSubreddit(subreddit), stamp),
    ...posts.map((post) => {
      const warnings = draftWarnings(post.channel, post, { keyword: key, link: links[post.channel], brand });
      for (const pair of duplicates) {
        if (pair.a === post.channel || pair.b === post.channel) {
          const other = pair.a === post.channel ? pair.b : pair.a;
          warnings.push(
            other === "page"
              ? "Too close to your page's own wording. Rewrite it in your words."
              : `Too close to the ${channelById(other)?.label || other}. Change one of them.`
          );
        }
      }
      return env.WAITLIST_DB.prepare(
        `INSERT INTO post_stack_posts (stack_id, channel, position, title, body, warnings_json, status, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`
      ).bind(id, post.channel, picked.indexOf(post.channel), post.title, post.body, JSON.stringify(warnings), stamp);
    })
  ];
  await env.WAITLIST_DB.batch(statements);
  const all = await postStacksFor(env, ownerEmail, report, { now });
  return all.stacks.find((row) => row.id === id);
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {unknown} stackId @returns {Promise<{ id: string, keyword: string, target_url: string } | null>} */
async function ownedStack(env, ownerEmail, site, stackId) {
  return env.WAITLIST_DB.prepare(
    `SELECT id, keyword, target_url FROM post_stacks WHERE id = ? AND owner_email = ? AND site_domain = ?`
  )
    .bind(String(stackId || ""), ownerEmail, site)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {StackReport | undefined} report @param {unknown} stackId @param {{ channel?: unknown, status?: unknown, postUrl?: unknown, post_url?: unknown, body?: unknown } | null | undefined} input @param {{ now?: number }} [options] */
export async function recordPost(env, ownerEmail, report, stackId, input, { now = Date.now() } = {}) {
  const site = siteOf(report);
  const stack = await ownedStack(env, ownerEmail, site, stackId);
  if (!stack) throw new PostStackError("Post stack not found.", 404, "NOT_FOUND");
  const channel = String(input?.channel || "");
  /** @type {{ status: string, post_url: string, body: string } | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT status, post_url, body FROM post_stack_posts WHERE stack_id = ? AND channel = ?`
  )
    .bind(stack.id, channel)
    .first();
  if (!existing) throw new PostStackError("That channel isn't in this stack.", 404, "NO_CHANNEL");
  const status = input?.status ? String(input.status) : input?.postUrl || input?.post_url ? "posted" : existing.status;
  if (!POST_STATUSES.includes(status)) throw new PostStackError("Unknown status.", 400, "BAD_STATUS");
  const rawUrl = String(input?.postUrl ?? input?.post_url ?? "").trim();
  if (rawUrl && !postUrlFits(channel, rawUrl))
    throw new PostStackError(
      `That link isn't a ${/** @type {PostChannel} the stack holds this channel, and stacks are made from known ids */ (channelById(channel)).label} address.`,
      400,
      "BAD_POST_URL"
    );
  const postUrl = rawUrl || existing.post_url;
  const body = typeof input?.body === "string" && input.body.trim() ? input.body.slice(0, 8000) : existing.body;
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE post_stack_posts SET status = ?, post_url = ?, body = ?,
      posted_at = CASE WHEN ? = 'posted' AND posted_at IS NULL THEN ? ELSE posted_at END,
      live_status = CASE WHEN post_url != ? THEN NULL ELSE live_status END,
      updated_at = ? WHERE stack_id = ? AND channel = ?`
  )
    .bind(status, postUrl, body, status, stamp, postUrl, stamp, stack.id, channel)
    .run();
  const all = await postStacksFor(env, ownerEmail, report, { now });
  return all.stacks.find((row) => row.id === stack.id);
}

const LOST_STATUSES = new Set(["gone", "no-link", "noindex"]);
const RECHECK_BATCH = 80;

/** @param {Env} env @param {CheckRow[]} rows @param {CheckOptions} [options] */
async function checkRows(env, rows, { fetcher, privateAddressResolver, now = Date.now() } = {}) {
  const get = politeFetcher(fetcher, privateAddressResolver);
  const stamp = new Date(now).toISOString();
  return runBounded(rows, 4, async (row) => {
    const verdict = livePostVerdict(await get(row.post_url), row.site_domain, row.channel);
    const keep = verdict.status === "unverifiable" && row.live_status && row.live_status !== "unverifiable";
    await env.WAITLIST_DB.prepare(
      `UPDATE post_stack_posts SET live_status = ?, live_checked_at = ? WHERE stack_id = ? AND channel = ?`
    )
      .bind(keep ? row.live_status : verdict.status, stamp, row.stack_id, row.channel)
      .run();
    return {
      stackId: row.stack_id,
      channel: row.channel,
      postUrl: row.post_url,
      ...verdict,
      previous: row.live_status || null,
      checkedAt: stamp
    };
  });
}

/** @param {Env} env @param {string} ownerEmail @param {StackReport | undefined} report @param {CheckOptions} [options] */
export async function checkPostedLinks(env, ownerEmail, report, options = {}) {
  const site = siteOf(report);
  /** @type {D1Result<CheckRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT p.stack_id, p.channel, p.post_url, p.live_status, s.site_domain FROM post_stack_posts p
      JOIN post_stacks s ON s.id = p.stack_id
      WHERE s.owner_email = ? AND s.site_domain = ? AND p.status = 'posted' AND p.post_url != ''
      ORDER BY COALESCE(p.live_checked_at, '') LIMIT ?`
  )
    .bind(ownerEmail, site, LIVE_CHECKS)
    .all();
  const checks = await checkRows(env, rows.results || [], options);
  return checks.map((row) => {
    /** @type {Partial<typeof row>} */
    const out = { ...row };
    delete out.previous;
    return out;
  });
}

/** @template {{ previous: string | null, status: string }} T @param {T[]} checks */
export function lostPosts(checks) {
  return checks.filter((row) => row.previous === "live" && LOST_STATUSES.has(row.status));
}

/** @param {Env} env @param {CheckOptions & { deliver?: typeof deliverApiWebhooks }} [options] */
export async function recheckDuePostStacks(env, { now = Date.now(), fetcher, privateAddressResolver, deliver } = {}) {
  if (!env?.WAITLIST_DB) return { checked: 0, lost: 0 };
  const postedBefore = new Date(now - CHECK_AFTER_DAYS * DAY_MS).toISOString();
  const checkedBefore = new Date(now - DAY_MS + 3_600_000).toISOString();
  /** @type {D1Result<CheckRow & { owner_email: string, keyword: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT p.stack_id, p.channel, p.post_url, p.live_status, s.site_domain, s.owner_email, s.keyword
      FROM post_stack_posts p JOIN post_stacks s ON s.id = p.stack_id
      WHERE p.status = 'posted' AND p.post_url != '' AND p.posted_at <= ?
        AND (p.live_checked_at IS NULL OR p.live_checked_at <= ?)
      ORDER BY COALESCE(p.live_checked_at, '') LIMIT ?`
  )
    .bind(postedBefore, checkedBefore, RECHECK_BATCH)
    .all();
  const due = rows.results || [];
  const checks = await checkRows(env, due, { fetcher, privateAddressResolver, now });
  const lost = lostPosts(checks);
  /** @type {Map<string, { channel: string, label: string, keyword: string, post_url: string, status: string, status_label: string }[]>} */
  const byOwner = new Map();
  for (const row of lost) {
    const source = /** @type {(typeof due)[number]} every lost check came from one of the due rows */ (
      due.find((item) => item.stack_id === row.stackId && item.channel === row.channel)
    );
    const key = `${source.owner_email}\n${source.site_domain}`;
    const list = byOwner.get(key) || [];
    list.push({
      channel: row.channel,
      label: channelById(row.channel)?.label || row.channel,
      keyword: source.keyword,
      post_url: row.postUrl,
      status: row.status,
      status_label: /** @type {Readonly<Record<string, string | undefined>>} */ (LIVE_LABELS)[row.status] || row.status
    });
    byOwner.set(key, list);
  }
  for (const [key, posts] of byOwner) {
    const [ownerEmail, site] = key.split("\n");
    await (deliver || deliverApiWebhooks)(env, ownerEmail, "post_stack.post_lost", {
      site: { host: site },
      posts
    }).catch((error) => console.error("Post stack alert failed", error));
  }
  return { checked: checks.length, lost: lost.length };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} accessMode @param {StackReport | undefined} report @param {unknown} stackId */
export async function nudgeIndexing(env, ownerEmail, accessMode, report, stackId) {
  const site = siteOf(report);
  const stack = await ownedStack(env, ownerEmail, site, stackId);
  if (!stack) throw new PostStackError("Post stack not found.", 404, "NOT_FOUND");
  const host = URL.canParse(stack.target_url) ? new URL(stack.target_url).hostname : "";
  const bing = await submitUrlsToBing(
    env,
    ownerEmail,
    /** @type {string | undefined} the request access mode */ (accessMode),
    host,
    [stack.target_url]
  );
  const property = await searchConsoleProperty(env, ownerEmail, stack.target_url, site);
  return {
    targetUrl: stack.target_url,
    bing: bing.submitted ? "submitted" : bing.reason || "not-connected",
    searchConsoleUrl: `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(property)}&id=${encodeURIComponent(stack.target_url)}`
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} accessMode @param {StackReport | undefined} report @param {unknown} stackId @param {unknown} channel @param {import("./post-publish.js").PublishOptions} [options] */
export async function publishStackPost(env, ownerEmail, accessMode, report, stackId, channel, options = {}) {
  const site = siteOf(report);
  const stack = await ownedStack(env, ownerEmail, site, stackId);
  if (!stack) throw new PostStackError("Post stack not found.", 404, "NOT_FOUND");
  /** @type {{ channel: string, title: string, body: string, status: string, post_url: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT channel, title, body, status, post_url FROM post_stack_posts WHERE stack_id = ? AND channel = ?`
  )
    .bind(stack.id, String(channel || ""))
    .first();
  if (!row) throw new PostStackError("That channel isn't in this stack.", 404, "NO_CHANNEL");
  const postUrl = await publishToChannel(
    env,
    {
      ownerEmail,
      accessMode,
      reportId: report?.id,
      post: {
        channel: row.channel,
        title: row.title || stack.keyword,
        body: row.body,
        status: row.status,
        postUrl: row.post_url,
        fileName: gistFileName(stack.keyword)
      }
    },
    options
  );
  return recordPost(env, ownerEmail, report, stack.id, { channel: row.channel, postUrl }, options);
}
