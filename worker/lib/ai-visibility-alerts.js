import { listPageOwner } from "../../shared/list-page-owner.js";
import { logServerError } from "./server-errors.js";
import robotsParser from "robots-parser";
import { listPageMentions, pageText, priceAmounts } from "../../shared/ai-visibility-depth.js";
/** @import { sentimentDrop, visibilityDrop } from "../../shared/ai-visibility-depth.js" */
import { extractLinks, salePageLinks, sellsPostsSignals } from "../../shared/backlink-audit.js";
import {
  CITED_SOURCE_LIMITS,
  placementCost,
  rankCitedSources,
  salePagePrice
} from "../../shared/cited-source-value.js";
import { CITATION_SOURCE_LABELS, PROVIDER_LABELS } from "../../shared/ai-visibility.js";
import { rangeText } from "../../shared/rate-range.js";
import { escapeHtml } from "../../shared/html.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { runBounded } from "./bounded.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { deliverApiWebhooks, webhookEventList } from "./webhooks.js";

/** @typedef {(input: string | URL, init?: RequestInit) => Promise<Response>} PageFetcher */
/** @typedef {(host: string) => Promise<boolean>} PrivateResolver */
/** @typedef {Map<string, Promise<ReturnType<typeof robotsParser>>>} RobotsMemo Each origin's robots.txt, read once per run */
/** @typedef {{ brand?: { name?: string, aliases?: string[], host?: string }, facts?: string, competitors?: Array<{ name: string, host?: string }> }} AlertPlan The run plan fields these alerts read */
/** @typedef {{ id: string, owner_email: string, site_id: string }} AlertRun An ai_visibility_runs row */
/** @typedef {{ domain: string, urls: string[], youMentioned?: boolean | null, [key: string]: unknown }} CitedDomain A cited domain from citedSourceDomains */
/** @typedef {{ source: string, prompt: string, replacedBy?: string[], [key: string]: unknown }} LostCitation */
/** @typedef {{ area: string, before: number, now: number }} AreaDrop */
/** @typedef {NonNullable<ReturnType<typeof sentimentDrop>>} SentimentDrop */
/** @typedef {NonNullable<ReturnType<typeof visibilityDrop>>} VisibilityDrop */
/** @typedef {import("./webhooks.js").FanOutOptions} FanOutOptions */
/** @typedef {{ appOrigin: string, unsubscribeUrl: string, host: string }} AlertLinks */

const LIST_TIMEOUT_MS = 10_000;
const LIST_BYTES = 600_000;
const USER_AGENT = "SEOFixKitBot/1.0 (+https://seofixkit.com/bot)";

/** @param {Response} response @param {number} limit @returns {Promise<string>} */
async function readCapped(response, limit) {
  if (!response.body?.getReader) return (await response.text().catch(() => "")).slice(0, limit);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (text.length < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return text.slice(0, limit);
}

/** @param {string} url @param {PageFetcher} fetcher @param {PrivateResolver} resolver */
async function politeGet(url, fetcher, resolver) {
  const { response } = await fetchPublicUrl(
    fetcher,
    url,
    {
      method: "GET",
      headers: { "user-agent": USER_AGENT, accept: "text/html,text/plain;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS)
    },
    { privateAddressResolver: resolver, maxRedirects: 3 }
  );
  return response;
}

/** @param {string} url @param {PageFetcher} fetcher @param {PrivateResolver} resolver @param {RobotsMemo} memo */
async function robotsAllow(url, fetcher, resolver, memo) {
  const origin = new URL(url).origin;
  if (!memo.has(origin)) {
    memo.set(
      origin,
      politeGet(`${origin}/robots.txt`, fetcher, resolver)
        .then(async (response) => (response.ok ? readCapped(response, 200_000) : ""))
        .catch(() => "")
        .then((text) => robotsParser(`${origin}/robots.txt`, text))
    );
  }
  const robots = await /** @type {Promise<ReturnType<typeof robotsParser>>} set just above */ (memo.get(origin));
  return robots.isAllowed(url, "SEOFixKitBot") !== false;
}

/** @template {{ url: string }} P
 * @param {P[] | null | undefined} pages
 * @param {AlertPlan} plan
 * @param {{ fetcher?: PageFetcher, resolver?: PrivateResolver }} [options]
 */
export async function checkListPages(
  pages,
  plan,
  { fetcher, resolver = (host) => resolvesToPrivateAddress(host, fetcher) } = {}
) {
  if (!pages?.length || !fetcher) return pages || [];
  const names = /** @type {string[]} filter(Boolean) drops the missing names */ (
    [plan.brand?.name, ...(plan.brand?.aliases || []), plan.brand?.host].filter(Boolean)
  );
  const currentPrices = priceAmounts(plan.facts || "");
  /** @type {RobotsMemo} */
  const memo = new Map();
  return runBounded(pages, 4, async (page) => {
    try {
      if (!(await robotsAllow(page.url, fetcher, resolver, memo))) return { ...page, includesYou: null, rivals: [] };
      const response = await politeGet(page.url, fetcher, resolver);
      if (!response.ok) {
        response.body?.cancel?.().catch?.(() => {});
        return { ...page, includesYou: null, rivals: [] };
      }
      const html = await readCapped(response, LIST_BYTES);
      return {
        ...page,
        ...listPageMentions(html, names, plan.competitors || [], { currentPrices }),
        ...listPageOwner(html, page.url)
      };
    } catch {
      return { ...page, includesYou: null, rivals: [] };
    }
  });
}

/** @param {string} url @param {PageFetcher} fetcher @param {PrivateResolver} resolver @param {RobotsMemo} memo */
async function readPage(url, fetcher, resolver, memo) {
  if (!(await robotsAllow(url, fetcher, resolver, memo))) return null;
  const response = await politeGet(url, fetcher, resolver);
  if (!response.ok) {
    response.body?.cancel?.().catch?.(() => {});
    return null;
  }
  return readCapped(response, LIST_BYTES);
}

/** @param {CitedDomain[]} rows cited domains from citedSourceDomains
 * @param {AlertPlan} plan the run plan, for the brand names
 * @param {{ fetcher?: PageFetcher, resolver?: PrivateResolver, listPages?: Array<{ url: string, includesYou?: unknown }> | null }} [options]
 * @returns {Promise<any[]>} ranked rows: the most cited page of the top domains is read once for sale-page links and
 *   the brand, and a sale page found is read once for a stated price */
export async function checkCitedSources(
  rows,
  plan,
  { fetcher, resolver = (host) => resolvesToPrivateAddress(host, fetcher), listPages = [] } = {}
) {
  const names = /** @type {string[]} filter(Boolean) drops the missing names */ (
    [plan.brand?.name, ...(plan.brand?.aliases || []), plan.brand?.host].filter(Boolean)
  );
  /** @type {Map<string, boolean>} */
  const listed = new Map();
  for (const page of listPages || []) {
    if (typeof page.includesYou !== "boolean") continue;
    const domain = rows.find((row) => row.urls.includes(page.url))?.domain;
    if (domain) listed.set(domain, listed.get(domain) || page.includesYou);
  }
  const base = rows.map((row) => ({
    ...row,
    checked: false,
    sellsPosts: [],
    youMentioned: listed.get(row.domain) ?? null
  }));
  if (!fetcher) return rankCitedSources(base);
  /** @type {RobotsMemo} */
  const memo = new Map();
  let priced = 0;
  const candidates = base
    .filter((row) => row.urls.length && placementCost(row).tier === "editorial")
    .slice(0, CITED_SOURCE_LIMITS.checked);
  const checked = await runBounded(candidates, 4, async (row) => {
    try {
      const url = row.urls[0];
      const html = await readPage(url, fetcher, resolver, memo);
      if (html === null) return row;
      const links = extractLinks(html, url);
      const sellsPosts = sellsPostsSignals(links, url);
      const mentioned = listPageMentions(html, names).includesYou;
      const result = { ...row, checked: true, sellsPosts, youMentioned: row.youMentioned || mentioned };
      const sale = salePageLinks(links, url)[0];
      if (sale && priced < CITED_SOURCE_LIMITS.priced) {
        priced += 1;
        const saleHtml = await readPage(sale.href, fetcher, resolver, memo).catch(() => null);
        const price = saleHtml === null ? null : salePagePrice(pageText(saleHtml));
        if (price) Object.assign(result, { price, pricePage: sale.href });
      }
      return result;
    } catch {
      return row;
    }
  });
  const byDomain = new Map(checked.map((row) => [row.domain, row]));
  return rankCitedSources(base.map((row) => byDomain.get(row.domain) || row));
}

/** @param {string} source */
const sourceLabel = (source) => CITATION_SOURCE_LABELS[source] || PROVIDER_LABELS[source] || source;

/** @param {AlertLinks & { lost: LostCitation[], count?: number }} input */
export function citationAlertEmail({ host, lost, count = lost.length, appOrigin, unsubscribeUrl }) {
  const subject = `${host} lost ${count} AI citation${count === 1 ? "" : "s"}`;
  const link = `${appOrigin}/beta/ai-visibility`;
  const lines = lost
    .slice(0, 10)
    .map(
      (row) =>
        `${sourceLabel(row.source)} no longer cites ${host} for “${row.prompt}”${row.replacedBy?.length ? `; it cites ${row.replacedBy.join(", ")} now` : ""}.`
    );
  return {
    subject,
    preheader: lines[0] || subject,
    text: `${subject}.\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\nSee what changed: ${link}\n\nStop these emails: ${unsubscribeUrl}`,
    html:
      `<h1 style="font-size:20px;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</h1>` +
      `<ul style="padding-left:18px;margin:0 0 16px">${lines.map((line) => `<li style="margin:0 0 6px">${escapeHtml(line)}</li>`).join("")}</ul>` +
      `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}">See what changed and how to win them back</a></p>` +
      `<p style="font-size:12px;color:#6b6a65;margin:0"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6a65">Stop these emails</a>.</p>`,
    tag: "ai-citation-lost"
  };
}

/** @param {Env} env @param {AlertRun} run @param {AlertPlan} plan @param {LostCitation[]} lost @param {FanOutOptions} [webhookOptions] @param {number} [count] */
export async function sendCitationAlerts(env, run, plan, lost, webhookOptions = {}, count = lost.length) {
  const host = plan.brand?.host || "";
  await deliverApiWebhooks(
    env,
    run.owner_email,
    "ai_visibility.citation_lost",
    {
      site: { host, id: run.site_id },
      run_id: run.id,
      lost_count: Math.max(count, lost.length),
      lost: lost.slice(0, 20).map((row) => ({ ...row, label: sourceLabel(row.source) }))
    },
    webhookOptions
  ).catch((caught) => logServerError(env, `ai-visibility:webhook:ai_visibility.citation_lost:${run.id}`, caught));
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, run.owner_email);
  if (!preferences?.auditEmails) return;
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  await sendWorkerEmail(env, {
    to: preferences.ownerEmail,
    ...citationAlertEmail({ host, lost, count: Math.max(count, lost.length), appOrigin, unsubscribeUrl }),
    unsubscribeUrl
  });
}

/** @param {AlertLinks & { areas: AreaDrop[], visibility?: VisibilityDrop | null }} input */
export function areaDropEmail({ host, areas, visibility = null, appOrigin, unsubscribeUrl }) {
  const subject = `AI answers name ${host} less in ${areas.length} area${areas.length === 1 ? "" : "s"}`;
  const link = `${appOrigin}/beta/ai-visibility`;
  const lines = [
    ...areas.slice(0, 9).map((row) => `${row.area}: named in ${row.before}% of answers last week, ${row.now}% now.`),
    ...(visibility?.overtakenBy?.length ? visibilityLines({ ...visibility, mentionDrop: false }) : [])
  ];
  return {
    subject,
    preheader: lines[0] || subject,
    text: `${subject}.\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\nSee which answers and directories changed: ${link}\n\nStop these emails: ${unsubscribeUrl}`,
    html:
      `<h1 style="font-size:20px;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</h1>` +
      `<ul style="padding-left:18px;margin:0 0 16px">${lines.map((line) => `<li style="margin:0 0 6px">${escapeHtml(line)}</li>`).join("")}</ul>` +
      `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}">See which answers and directories changed</a></p>` +
      `<p style="font-size:12px;color:#6b6a65;margin:0"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6a65">Stop these emails</a>.</p>`,
    tag: "ai-area-dropped"
  };
}

/** @param {Env} env @param {AlertRun} run @param {AlertPlan} plan @param {AreaDrop[]} areas @param {FanOutOptions} [webhookOptions] @param {VisibilityDrop | null} [visibility] */
export async function sendAreaAlerts(env, run, plan, areas, webhookOptions = {}, visibility = null) {
  const host = plan.brand?.host || "";
  await deliverApiWebhooks(
    env,
    run.owner_email,
    "ai_visibility.area_dropped",
    { site: { host, id: run.site_id }, run_id: run.id, areas, ...(visibility ? { visibility } : {}) },
    webhookOptions
  ).catch((caught) => logServerError(env, `ai-visibility:webhook:ai_visibility.area_dropped:${run.id}`, caught));
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, run.owner_email);
  if (!preferences?.auditEmails) return;
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  await sendWorkerEmail(env, {
    to: preferences.ownerEmail,
    ...areaDropEmail({ host, areas, visibility, appOrigin, unsubscribeUrl }),
    unsubscribeUrl
  });
}

/** @param {AlertLinks & { drop: SentimentDrop }} input */
export function sentimentDropEmail({ host, drop, appOrigin, unsubscribeUrl }) {
  const subject = `AI answers about ${host} turned more negative`;
  const link = `${appOrigin}/beta/ai-visibility`;
  const lines = [
    `${drop.now}% of answers that name you are negative or mixed, up from ${drop.before}% at the last check.`,
    ...drop.engines
      .slice(0, 4)
      .map((row) => `${PROVIDER_LABELS[row.engine] || row.engine}: ${row.before}% to ${row.now}% negative.`),
    ...(drop.topNegativeAspect
      ? [`Most negative topic: ${drop.topNegativeAspect.label} (${drop.topNegativeAspect.negativeRate}% negative).`]
      : [])
  ];
  return {
    subject,
    preheader: lines[0],
    text: `${subject}.\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\nSee what drives negative opinions: ${link}\n\nStop these emails: ${unsubscribeUrl}`,
    html:
      `<h1 style="font-size:20px;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</h1>` +
      `<ul style="padding-left:18px;margin:0 0 16px">${lines.map((line) => `<li style="margin:0 0 6px">${escapeHtml(line)}</li>`).join("")}</ul>` +
      `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}">See what drives negative opinions</a></p>` +
      `<p style="font-size:12px;color:#6b6a65;margin:0"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6a65">Stop these emails</a>.</p>`,
    tag: "ai-sentiment-dropped"
  };
}

/** @param {Env} env @param {AlertRun} run @param {AlertPlan} plan @param {SentimentDrop} found @param {FanOutOptions} [webhookOptions] */
export async function sendSentimentAlerts(env, run, plan, found, webhookOptions = {}) {
  const host = plan.brand?.host || "";
  const drop = {
    ...found,
    engines: found.engines.map((row) => ({ ...row, label: PROVIDER_LABELS[row.engine] || row.engine }))
  };
  await deliverApiWebhooks(
    env,
    run.owner_email,
    "ai_visibility.sentiment_dropped",
    { site: { host, id: run.site_id }, run_id: run.id, sentiment: drop },
    webhookOptions
  ).catch((caught) => logServerError(env, `ai-visibility:webhook:ai_visibility.sentiment_dropped:${run.id}`, caught));
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, run.owner_email);
  if (!preferences?.auditEmails) return;
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  await sendWorkerEmail(env, {
    to: preferences.ownerEmail,
    ...sentimentDropEmail({ host, drop, appOrigin, unsubscribeUrl }),
    unsubscribeUrl
  });
}

/** @param {VisibilityDrop} drop */
function visibilityLines(drop) {
  return [
    ...(drop.mentionDrop
      ? [
          `Named in ${drop.now}% of AI answers${drop.nowRange ? ` (likely ${rangeText(drop.nowRange)})` : ""}, down from ${drop.before}%${drop.beforeRange ? ` (likely ${rangeText(drop.beforeRange)})` : ""} at the last full check. The ranges don't overlap, so this is more than normal run-to-run variation.`
        ]
      : []),
    ...drop.overtakenBy
      .slice(0, 3)
      .map(
        (/** @type {VisibilityDrop["overtakenBy"][number]} */ row) =>
          `${row.name} now has ${row.now}% share of voice (was ${row.before}%), ahead of your ${drop.share?.now ?? 0}%.`
      )
  ];
}

/** @param {AlertLinks & { drop: VisibilityDrop }} input */
export function visibilityDropEmail({ host, drop, appOrigin, unsubscribeUrl }) {
  const rival = drop.overtakenBy[0];
  const subject =
    drop.mentionDrop || !rival ? `AI answers name ${host} less often` : `${rival.name} overtook ${host} in AI answers`;
  const link = `${appOrigin}/beta/ai-visibility`;
  const lines = visibilityLines(drop);
  return {
    subject,
    preheader: lines[0] || subject,
    text: `${subject}.\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\nSee which questions and engines changed: ${link}\n\nStop these emails: ${unsubscribeUrl}`,
    html:
      `<h1 style="font-size:20px;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</h1>` +
      `<ul style="padding-left:18px;margin:0 0 16px">${lines.map((line) => `<li style="margin:0 0 6px">${escapeHtml(line)}</li>`).join("")}</ul>` +
      `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}">See which questions and engines changed</a></p>` +
      `<p style="font-size:12px;color:#6b6a65;margin:0"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6a65">Stop these emails</a>.</p>`,
    tag: "ai-visibility-dropped"
  };
}

/** @param {Env} env @param {AlertRun} run @param {AlertPlan} plan @param {VisibilityDrop} drop @param {FanOutOptions & { coveredByAreas?: boolean }} [options] */
export async function sendVisibilityAlerts(env, run, plan, drop, { coveredByAreas = false, ...webhookOptions } = {}) {
  const host = plan.brand?.host || "";
  await deliverApiWebhooks(
    env,
    run.owner_email,
    "ai_visibility.dropped",
    { site: { host, id: run.site_id }, run_id: run.id, visibility: drop },
    coveredByAreas
      ? {
          ...webhookOptions,
          skipPush: true,
          skipWebhook: (row) => webhookEventList(row).includes("ai_visibility.area_dropped")
        }
      : webhookOptions
  ).catch((caught) => logServerError(env, `ai-visibility:webhook:ai_visibility.dropped:${run.id}`, caught));
  if (coveredByAreas || !env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, run.owner_email);
  if (!preferences?.auditEmails) return;
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  await sendWorkerEmail(env, {
    to: preferences.ownerEmail,
    ...visibilityDropEmail({ host, drop, appOrigin, unsubscribeUrl }),
    unsubscribeUrl
  });
}
