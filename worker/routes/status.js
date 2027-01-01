import { dodoCheckoutConfigStatus } from "../../shared/dodo.js";
import { VERSION } from "../../shared/audit-basics.js";
import { esc } from "../../shared/free-tools/render.js";
import { jsonNoStore } from "../lib/http.js";
import { readUpstreamStatus, upstreamTrouble } from "../lib/upstream-status.js";
import { bindingStatus } from "./health.js";
import { publicProductPageHtml } from "./pages.js";
import { GEMINI_KEY_HEARTBEAT, configuredEngines, engineName, scrapedEngine } from "../lib/ai-answer-engines.js";
import { aiEngineHealth } from "../lib/attribution.js";
import { readyIntegrations } from "../lib/integration-ready.js";
import { openaiAdsConfigured } from "../lib/openai-ads.js";
import { metaAdsOn, tiktokAdsOn } from "../lib/ad-libraries.js";
import { syntheticFailureStreaks } from "../lib/reliability.js";
import { mostlyFailing, toolOutcomeTotals } from "../lib/tool-outcomes.js";
import { LIVE_TOOL_SLUGS } from "../../shared/free-tools/live-slugs.js";

const CHECK_BUCKET_MS = 15 * 60_000;
const HISTORY_DAYS = 90;
const RECENT_AUDIT_MS = 7 * 86_400_000;
const DAY_MS = 86_400_000;
const STATUS_DEADLINE_MS = 2500;

/** @param {string[]} names */
const andList = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(""));

/** @template T
 * @param {Promise<T>} promise each live read gets this long, so a slow database makes the page say so instead of
 * never loading.
 * @returns {Promise<T>}
 */
export function beforeDeadline(promise, ms = STATUS_DEADLINE_MS) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** @typedef {{ name: string, detail?: string, status: string, key?: string }} StatusPart */
/** @typedef {{ status: string, summary?: string, checkedAt: string, components: StatusPart[], integrations: StatusPart[], ok?: boolean, lastAuditCompletedAt?: {} | null }} StatusView What the status page shows */
/** @typedef {Awaited<ReturnType<typeof readUpstreamStatus>>} UpstreamRows */

/** @param {Env} env */
async function databaseCheck(env, now = Date.now()) {
  try {
    const row = await beforeDeadline(
      env.WAITLIST_DB.prepare(
        `SELECT (SELECT MAX(completed_at) FROM audit_jobs WHERE status = 'completed') AS last,
        (SELECT COUNT(*) FROM audit_jobs WHERE status = 'failed' AND updated_at >= ?) AS failed,
        (SELECT COUNT(*) FROM audit_jobs WHERE status = 'completed' AND completed_at >= ?) AS completed,
        (SELECT COUNT(*) FROM access_events WHERE step = 'access_link_sent' AND created_at >= ?) AS links_sent,
        (SELECT COUNT(*) FROM access_events WHERE step = 'access_link_failed' AND created_at >= ?) AS links_failed`
      )
        .bind(...Array(4).fill(new Date(now - 60 * 60_000).toISOString()))
        .first()
    );
    const failed = Number(row?.failed || 0);
    return {
      ok: true,
      lastAuditAt: row?.last || null,
      auditsFailing: failed >= 3 && failed > Number(row?.completed || 0),
      signInEmailsFailing: Number(row?.links_failed || 0) > 0 && Number(row?.links_sent || 0) === 0
    };
  } catch {
    return { ok: false, lastAuditAt: null, auditsFailing: false, signInEmailsFailing: false };
  }
}

const SYNTHETIC_PARTS = Object.freeze({
  mcp: { key: "website", detail: "The MCP server for AI agents failed our last two checks. We’re looking into it." },
  "public-check": {
    key: "audits",
    detail: "The free page check failed our last two checks. We’re looking into it."
  },
  "sign-in": { key: "sign-in", detail: "A test sign-in email failed our last two checks. We’re looking into it." },
  "dodo-checkout": {
    key: "payments",
    detail: "A test checkout failed our last two checks. We’re looking into it."
  }
});
const PAGE_CHECK_FAILING_MIN = 3;
const LIVE_TOOLS_FAILING_MIN = 5;

/** @description What really happened in the last hour: the checks people ran (tool_outcomes) and the
 * 15-minute synthetic runs (synthetic_checks). A part whose recent runs mostly failed, or whose synthetic
 * check failed twice in a row, is not working, whatever its bindings say.
 * @param {Env} env */
async function recentOutcomes(env, now = Date.now()) {
  const since = now - 60 * 60_000;
  const [tools, synthetic] = await Promise.all([
    beforeDeadline(toolOutcomeTotals(env, since)).catch(
      () => /** @type {Awaited<ReturnType<typeof toolOutcomeTotals>>} */ ({})
    ),
    (async () =>
      (
        await beforeDeadline(
          env.WAITLIST_DB.prepare(
            `SELECT check_name, ok, detail, created_at FROM synthetic_checks WHERE created_at >= ?`
          )
            .bind(new Date(since).toISOString())
            .all()
        )
      ).results || [])().catch(() => [])
  ]);
  const live = LIVE_TOOL_SLUGS.reduce(
    (sum, slug) => ({ ok: sum.ok + (tools[slug]?.ok || 0), failed: sum.failed + (tools[slug]?.failed || 0) }),
    { ok: 0, failed: 0 }
  );
  return {
    pageChecksFailing: mostlyFailing(tools["page-check"] || { ok: 0, failed: 0 }, PAGE_CHECK_FAILING_MIN),
    liveToolsFailing: mostlyFailing(live, LIVE_TOOLS_FAILING_MIN),
    syntheticDown: new Map(
      syntheticFailureStreaks(synthetic)
        .filter((streak) => SYNTHETIC_PARTS[/** @type {keyof typeof SYNTHETIC_PARTS} */ (streak.name)])
        .map((streak) => [
          SYNTHETIC_PARTS[/** @type {keyof typeof SYNTHETIC_PARTS} */ (streak.name)].key,
          SYNTHETIC_PARTS[/** @type {keyof typeof SYNTHETIC_PARTS} */ (streak.name)].detail
        ])
    )
  };
}

/** @param {Env} env */
async function ownSiteAudit(env) {
  try {
    const host = new URL(String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")).hostname.replace(/^www\./, "");
    const row = await beforeDeadline(
      env.WAITLIST_DB.prepare(
        `SELECT status, created_at, completed_at FROM audit_jobs WHERE access_mode = 'founder-override'
          AND target_host IN (?, ?) ORDER BY created_at DESC LIMIT 1`
      )
        .bind(host, `www.${host}`)
        .first()
    );
    return row ? { status: row.status, queuedAt: row.created_at, completedAt: row.completed_at || null } : null;
  } catch {
    return null;
  }
}

/** @param {Env} env
 * @param {string} sinceIso */
async function webhookDeliveries(env, sinceIso) {
  try {
    const row = await beforeDeadline(
      env.WAITLIST_DB.prepare(
        `SELECT COUNT(*) AS sent, SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered
         FROM api_webhook_events WHERE created_at >= ?`
      )
        .bind(sinceIso)
        .first()
    );
    return { ok: true, sent: Number(row?.sent || 0), delivered: Number(row?.delivered || 0) };
  } catch {
    return { ok: false, sent: 0, delivered: 0 };
  }
}

/** @param {Env} env
 * @param {string} since */
async function geminiKeyError(env, since) {
  const row = await env.WAITLIST_DB?.prepare(
    `SELECT last_ok_at, last_error_at, error FROM ops_heartbeats WHERE name = ?`
  )
    .bind(GEMINI_KEY_HEARTBEAT)
    .first()
    .catch(() => null);
  if (!row?.last_error_at || row.last_error_at < since || row.last_error_at <= (row.last_ok_at || "")) return "";
  return String(row.error || "unknown error").slice(0, 160);
}

/** @param {Env} [env] */
export async function integrationStatus(env = /** @type {Env} */ ({}), now = Date.now()) {
  const since = new Date(now - DAY_MS).toISOString();
  const engines = configuredEngines(env);
  const [engineHealth, webhooks, geminiKey] = await Promise.all([
    engines.length ? beforeDeadline(aiEngineHealth(env, since)).catch(() => []) : [],
    webhookDeliveries(env, since),
    engines.some((engine) => engine.key === "gemini") ? geminiKeyError(env, since) : ""
  ]);
  const failingEngines = [
    ...new Map(
      engineHealth
        .filter((row) => row.failing)
        .map((row) => [
          row.provider,
          `${engineName(/** @type {string} */ (row.provider))}${row.lastError ? ` (last error: ${row.lastError.slice(0, 120)})` : ""}`
        ])
    ).values()
  ];
  const webhooksFailing = !webhooks.ok || (webhooks.sent >= 10 && webhooks.delivered === 0);
  const ready = readyIntegrations(env);
  return /** @type {Array<{ key: string, name: string, ok: boolean, detail: string }>} */ (
    [
      ready.has("google") && {
        key: "google",
        name: "Google Search Console and Analytics",
        ok: true,
        detail: "Read-only connections to Search Console, GA4, Business Profile and Merchant Center."
      },
      ready.has("google-ads") && {
        key: "google-ads",
        name: "Google Ads",
        ok: true,
        detail: "Account audits and approved changes."
      },
      ready.has("microsoft-ads") && {
        key: "microsoft-ads",
        name: "Microsoft Advertising",
        ok: true,
        detail: "Account audits and approved changes."
      },
      openaiAdsConfigured(env) && {
        key: "openai-ads",
        name: "OpenAI Ads",
        ok: true,
        detail: "ChatGPT ads account audits and approved pauses, with your own key."
      },
      ready.has("bing") && {
        key: "bing",
        name: "Bing Webmaster Tools",
        ok: true,
        detail: "Backlinks, keywords and URL submission with your own Bing key."
      },
      ready.has("github") && {
        key: "github",
        name: "GitHub pull requests",
        ok: true,
        detail: "The SEO Fix Kit GitHub App that opens fix pull requests."
      },
      ready.has("wordpress") && {
        key: "wordpress",
        name: "WordPress",
        ok: true,
        detail: "Previewed fixes through the SEO Fix Kit Connector plugin."
      },
      ready.has("shopify") && {
        key: "shopify",
        name: "Shopify",
        ok: true,
        detail: "Previewed fixes through the Shopify app."
      },
      ready.has("webflow") && {
        key: "webflow",
        name: "Webflow",
        ok: true,
        detail: "Previewed fixes through the Webflow app."
      },
      engines.length > 0 && {
        key: "ai-engines",
        name: "AI answer tracking",
        ok: failingEngines.length === 0,
        detail: `${
          failingEngines.length
            ? `${andList(failingEngines)} answered none of our checks in the last 24 hours. Results for ${failingEngines.length === 1 ? "it" : "them"} are delayed.`
            : `Weekly checks of ${andList(engines.map((engine) => engineName(engine.key)))}.`
        }${geminiKey ? ` The Gemini API key is failing (${geminiKey})${scrapedEngine(env, "gemini") ? ", so Gemini answers come from the answer scraper" : ""}.` : ""}`
      },
      metaAdsOn(env) && {
        key: "meta-ads",
        name: "Competitors' Meta ads",
        ok: true,
        detail: "Competitors' Facebook and Instagram ads from Meta's Ad Library."
      },
      tiktokAdsOn(env) && {
        key: "tiktok-ads",
        name: "Competitors' TikTok ads",
        ok: true,
        detail: "Competitors' TikTok ads shown in Europe, from TikTok's ad library."
      },
      {
        key: "webhooks",
        name: "Webhooks and chat alerts",
        ok: !webhooksFailing,
        detail: webhooksFailing
          ? "No webhook or chat alert was delivered in the last 24 hours. We're looking into it."
          : "Signed webhooks and Slack, Teams, Discord and Google Chat alerts."
      }
    ].filter(Boolean)
  ).map(({ key, name, ok, detail }) => ({ key, name, status: ok ? "operational" : "down", detail }));
}

/** @param {Env} [env] */
export async function serviceStatus(env = /** @type {Env} */ ({})) {
  const bindings = bindingStatus(env);
  const [database, integrations, selfAudit, recent] = await Promise.all([
    databaseCheck(env),
    integrationStatus(env),
    ownSiteAudit(env),
    recentOutcomes(env)
  ]);
  const dodo = dodoCheckoutConfigStatus(env);
  const components = [
    { key: "website", name: "Website and API", ok: true, detail: "Serving this page." },
    {
      key: "audits",
      name: "Page checks and site audits",
      ok:
        bindings.browserRun &&
        bindings.auditQueue &&
        database.ok &&
        !database.auditsFailing &&
        !recent.pageChecksFailing,
      detail: database.auditsFailing
        ? "Most audits in the last hour failed. We’re looking into it."
        : recent.pageChecksFailing
          ? "Most free page checks in the last hour failed on our side. We’re looking into it."
          : "Real-browser rendering, the audit queue and the database."
    },
    {
      key: "tools",
      name: "Free SEO tools",
      ok: !recent.liveToolsFailing,
      detail: recent.liveToolsFailing
        ? "Most live checks in the free tools failed in the last hour. We’re looking into it."
        : "Live checks in the free tools: redirects, headers, indexability, AI crawlers, structured data and Core Web Vitals."
    },
    {
      key: "reports",
      name: "Saved reports and share links",
      ok: bindings.reportStorage && database.ok,
      detail: "Report storage and the database."
    },
    {
      key: "sign-in",
      name: "Sign-in emails",
      ok: bindings.emailNotifications && !database.signInEmailsFailing,
      detail: database.signInEmailsFailing
        ? "Sign-in emails failed to send in the last hour. Sign in with Google while we look into it."
        : "Sending the email that signs you in."
    },
    {
      key: "payments",
      name: "Fix Pack checkout",
      ok: Boolean(dodo.checkoutReady && dodo.webhookSecret),
      detail: "Checkout and payment confirmation through Dodo Payments."
    }
  ].map((component) =>
    recent.syntheticDown.has(component.key)
      ? { ...component, ok: false, detail: recent.syntheticDown.get(component.key) }
      : component
  );
  const down = components.filter((component) => !component.ok);
  return {
    ok: down.length === 0,
    status: down.length === 0 ? "operational" : "degraded",
    summary:
      down.length === 0 ? "All systems working" : `${down.length} part${down.length === 1 ? "" : "s"} not working`,
    checkedAt: new Date().toISOString(),
    lastAuditCompletedAt: database.lastAuditAt,
    ownSiteAudit: selfAudit,
    version: VERSION,
    components: components.map(({ key, name, ok, detail }) => ({
      key,
      name,
      status: ok ? "operational" : "down",
      detail
    })),
    integrations
  };
}

/** @param {Env} env */
export async function recordStatusCheck(env, now = Date.now()) {
  const status = await serviceStatus(env);
  const down = status.components.filter((item) => item.status !== "operational").map((item) => item.name);
  const bucket = new Date(Math.floor(now / CHECK_BUCKET_MS) * CHECK_BUCKET_MS).toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`INSERT OR IGNORE INTO status_checks (checked_at, ok, down) VALUES (?, ?, ?)`).bind(
      bucket,
      status.ok ? 1 : 0,
      down.join(", ")
    ),
    env.WAITLIST_DB.prepare(`DELETE FROM status_checks WHERE checked_at < ?`).bind(
      new Date(now - HISTORY_DAYS * DAY_MS).toISOString()
    )
  ]);
}

/** @param {Array<{ checked_at: string, ok: number, down?: string | null }>} [rows] */
export function summarizeStatusChecks(rows = [], now = Date.now()) {
  const days = [];
  const byDay = new Map();
  for (let i = HISTORY_DAYS - 1; i >= 0; i -= 1) {
    const date = new Date(now - i * DAY_MS).toISOString().slice(0, 10);
    const day = { date, checks: 0, ok: 0 };
    days.push(day);
    byDay.set(date, day);
  }
  const incidents = [];
  let open = null;
  for (const row of [...rows].sort((a, b) => String(a.checked_at).localeCompare(String(b.checked_at)))) {
    const day = byDay.get(String(row.checked_at).slice(0, 10));
    if (day) {
      day.checks += 1;
      if (Number(row.ok)) day.ok += 1;
    }
    if (!Number(row.ok)) {
      if (!open) {
        open = { start: row.checked_at, end: row.checked_at, parts: new Set() };
        incidents.push(open);
      }
      open.end = new Date(Date.parse(row.checked_at) + CHECK_BUCKET_MS).toISOString();
      for (const part of String(row.down || "")
        .split(", ")
        .filter(Boolean))
        open.parts.add(part);
    } else open = null;
  }
  const checks = days.reduce((sum, day) => sum + day.checks, 0);
  const ok = days.reduce((sum, day) => sum + day.ok, 0);
  const first = days.findIndex((day) => day.checks);
  return {
    days,
    since: first < 0 ? null : days[first].date,
    daysCovered: first < 0 ? 0 : days.length - first,
    uptime: checks ? Math.floor((ok / checks) * 10000) / 100 : null,
    incidents: incidents.reverse().map((item) => ({ start: item.start, end: item.end, parts: [...item.parts] }))
  };
}

/** @param {Env} env */
export async function statusHistory(env, now = Date.now()) {
  try {
    const { results } = await beforeDeadline(
      env.WAITLIST_DB.prepare(
        `SELECT checked_at, ok, down FROM status_checks WHERE checked_at >= ? ORDER BY checked_at`
      )
        .bind(new Date(now - HISTORY_DAYS * DAY_MS).toISOString())
        .all()
    );
    return summarizeStatusChecks(
      /** @type {Array<{ checked_at: string, ok: number, down: string | null }>} */ (results || []),
      now
    );
  } catch {
    return summarizeStatusChecks([], now);
  }
}

/** @param {string} origin
 * @param {ReturnType<typeof summarizeStatusChecks>} history */
export function statusFeed(origin, history) {
  const entries = history.incidents
    .slice(0, 20)
    .map(
      (item) => `  <entry>
    <id>${origin}/status#${esc(item.start)}</id>
    <title>${esc(item.parts.join(", ") || "Service")} not working</title>
    <updated>${esc(item.end)}</updated>
    <link href="${origin}/status"/>
    <summary>${esc(item.parts.join(", ") || "Part of SEO Fix Kit")} failed its checks from ${esc(item.start.slice(0, 16).replace("T", " "))} to ${esc(item.end.slice(0, 16).replace("T", " "))} UTC.</summary>
  </entry>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${origin}/status/feed.xml</id>
  <title>SEO Fix Kit status</title>
  <link href="${origin}/status"/>
  <updated>${esc(history.incidents[0]?.end || new Date().toISOString())}</updated>
${entries}
</feed>
`;
}

/** @param {Request} _request
 * @param {Env} env */
export async function getStatusJson(_request, env) {
  const [status, history, upstream] = await Promise.all([
    serviceStatus(env),
    statusHistory(env),
    beforeDeadline(readUpstreamStatus(env)).catch(() => [])
  ]);
  return jsonNoStore({
    ...status,
    history,
    upstream: upstreamTrouble(upstream).map(({ key, name, affects, indicator, description, incidents, since }) => ({
      key,
      name,
      affects,
      indicator,
      description,
      incidents,
      since
    }))
  });
}

/** @param {UpstreamRows} [upstream] */
function upstreamHtml(upstream = []) {
  const trouble = upstreamTrouble(upstream);
  if (!trouble.length) return "";
  const rows = trouble
    .map((row) => {
      const first = row.incidents[0];
      const title = first?.name || row.description || "Reported problem";
      const link = first?.url ? ` <a href="${esc(first.url)}" rel="noopener">Details</a>` : "";
      return `<li class="status-row">
            <span class="status-dot ${row.indicator === "maintenance" ? "warn" : "down"}" aria-hidden="true"></span>
            <span><strong>${esc(row.name)}: ${esc(title)}</strong><small>Can affect ${esc(row.affects)}. Reported since ${esc(String(row.since).slice(0, 16).replace("T", " "))} UTC.${link}</small></span>
            <span class="status-word ${row.indicator === "maintenance" ? "warn" : "down"}">${row.indicator === "maintenance" ? "Maintenance" : "Incident"}</span>
          </li>`;
    })
    .join("\n          ");
  return `
      <section class="band" aria-label="Providers we depend on">
        <h2>Providers we depend on</h2>
        <p>These providers report a problem on their own status pages right now. It may slow or block the parts named.</p>
        <ul class="status-list status-upstream">
          ${rows}
        </ul>
      </section>`;
}

/** @param {string} iso */
function relativeTime(iso, now = Date.now()) {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const minutes = Math.max(0, Math.round((now - then) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}

const DAY_LABEL = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** @param {string} origin
 * @param {ReturnType<typeof summarizeStatusChecks> | null} history */
function historyHtml(origin, history, newLook = false) {
  if (!history?.days?.some((day) => day.checks)) return "";
  const covered = history.daysCovered || history.days.length;
  const partial = covered < history.days.length && Boolean(history.since);
  const since = partial ? DAY_LABEL.format(new Date(`${history.since}T00:00:00Z`)) : "";
  const period = partial
    ? `Since ${since} (${covered} day${covered === 1 ? "" : "s"} of checks)`
    : `Last ${history.days.length} days`;
  const dayName = (date = "") => (newLook ? DAY_LABEL.format(new Date(`${date}T00:00:00Z`)) : date);
  const shown = partial ? history.days.slice(history.days.length - covered) : history.days;
  const bars = shown
    .map((/** @type {{ date: string, checks: number, ok: number }} */ day) => {
      const share = day.checks ? day.ok / day.checks : null;
      const tone = share === null ? "none" : share === 1 ? "up" : share >= 0.95 ? "warn" : "down";
      const label =
        share === null
          ? `${dayName(day.date)}: no data`
          : `${dayName(day.date)}: ${Math.floor(share * 1000) / 10}% of checks passed`;
      return `<span class="status-day ${tone}" role="img" title="${esc(label)}" aria-label="${esc(label)}"></span>`;
    })
    .join("");
  const incidents = history.incidents.length
    ? `<ul class="status-incidents">${history.incidents
        .slice(0, 10)
        .map(
          (item) =>
            `<li><strong>${esc(item.parts.join(", ") || "Service")}</strong> not working, ${esc(`${dayName(item.start.slice(0, 10))} ${item.start.slice(11, 16)}`)} to ${esc(item.end.slice(11, 16))} UTC</li>`
        )
        .join("")}</ul>`
    : `<p>No incidents ${partial ? `since ${esc(since)}` : "in the last 90 days"}.</p>`;
  return `
      <section class="band" aria-label="${esc(period)}">
        <h2>${esc(period)}${history.uptime === null ? "" : `: ${history.uptime}% of checks passed`}</h2>
        <div class="status-days">${bars}</div>
        <p class="status-days-key">Each bar is one day of checks every 15 minutes. Oldest on the left.${partial ? " Checks started on the first day shown." : ""}</p>
        ${incidents}
        <p>Follow incidents in a feed reader: <a href="${origin}/status/feed.xml">status feed</a>.</p>
      </section>`;
}

/** @param {string} iso
 * @param {boolean} newLook */
const checkedLabel = (iso, newLook) => {
  const when = new Date(iso);
  if (!newLook || Number.isNaN(when.getTime())) return `${iso.replace("T", " ").slice(0, 16)} UTC`;
  return `${DAY_LABEL.format(when)}, ${iso.slice(11, 16)} UTC`;
};

/** @param {string} origin
 * @param {StatusView} status
 * @param {UpstreamRows} [upstream]
 * @param {ReturnType<typeof summarizeStatusChecks> | null} [history] */
export function statusHtml(origin, status, history = null, upstream = [], { newLook = false } = {}) {
  const rows = status.components
    .map(
      (/** @type {StatusPart} */ component) => `<li class="status-row">
            <span class="status-dot ${component.status === "operational" ? "up" : "down"}" aria-hidden="true"></span>
            <span><strong>${esc(component.name)}</strong><small>${esc(component.detail)}</small></span>
            <span class="status-word ${component.status === "operational" ? "up" : "down"}">${component.status === "operational" ? "Working" : "Not working"}</span>
          </li>`
    )
    .join("\n          ");
  const integrations = status.integrations || [];
  const integrationsDown = integrations.filter(
    (/** @type {StatusPart} */ item) => item.status !== "operational"
  ).length;
  const integrationRows = integrations
    .map(
      (/** @type {StatusPart} */ component) => `<li class="status-row">
            <span class="status-dot ${component.status === "operational" ? "up" : "down"}" aria-hidden="true"></span>
            <span><strong>${esc(component.name)}</strong><small>${esc(component.detail)}</small></span>
            <span class="status-word ${component.status === "operational" ? "up" : "down"}">${component.status === "operational" ? "Working" : "Delayed"}</span>
          </li>`
    )
    .join("\n          ");
  const lastAudit =
    status.lastAuditCompletedAt &&
    Date.now() - Date.parse(/** @type {string} */ (status.lastAuditCompletedAt)) <= RECENT_AUDIT_MS
      ? relativeTime(/** @type {string} */ (status.lastAuditCompletedAt))
      : null;
  return publicProductPageHtml({
    origin,
    path: "/status",
    title: "Service status and uptime",
    description:
      "Live status of SEO Fix Kit: page checks, site audits, free tools, reports, sign-in emails, checkout and each integration, checked when you load the page.",
    eyebrow: "Status",
    heading: status.ok ? "Service status: all systems working." : "Service status: some things aren’t working.",
    lead: status.ok
      ? "SEO Fix Kit service status: every system passed its check just now."
      : "SEO Fix Kit service status: the systems marked below are not working right now. We’re on it.",
    body: `
      <section class="status-board" aria-label="Service status">
        <div class="status-head ${status.ok ? "up" : "down"}">
          <span class="status-dot ${status.ok ? "up" : "down"}" aria-hidden="true"></span>
          <strong>${esc(status.summary)}</strong>
          <time datetime="${esc(status.checkedAt)}">Checked ${esc(checkedLabel(status.checkedAt, newLook))}</time>
        </div>
        <ul class="status-list">
          ${rows}
        </ul>
      </section>${
        integrations.length
          ? `
      <section class="status-board" aria-label="Integrations">
        <div class="status-head ${integrationsDown ? "down" : "up"}">
          <span class="status-dot ${integrationsDown ? "down" : "up"}" aria-hidden="true"></span>
          <strong>${integrationsDown ? `${integrationsDown} integration${integrationsDown === 1 ? "" : "s"} delayed` : "All integrations working"}</strong>
        </div>
        <ul class="status-list">
          ${integrationRows}
        </ul>
      </section>`
          : ""
      }${upstreamHtml(upstream)}${historyHtml(origin, history, newLook)}
      <section class="band">
        <h2>About this page</h2>
        <p>Each part is checked live when you load this page: the services it depends on are connected, the database answers, and the checks people ran in the last hour and our own test runs every 15 minutes mostly worked.${
          lastAudit ? ` The last site audit finished ${esc(lastAudit)}.` : ""
        } ${history?.days?.some((day) => day.checks) ? "The history above comes from the same check, run every 15 minutes." : "The same check runs every 15 minutes, and its history appears here once there is some."}</p>
        <p>Something not working that shows as working here? Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. Developers can read the same data as JSON at <a href="${origin}/api/status"><code>/api/status</code></a>.</p>
      </section>`,
    extraStyle: `
      .status-board { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-sm); margin: 0 0 40px; overflow: hidden; }
      .status-head { align-items: center; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 8px 12px; padding: 18px 24px; }
      .status-head.up { background: var(--success-surface); }
      .status-head.down { background: var(--error-surface); }
      .status-head strong { color: var(--ink); font-size: 17px; }
      .status-head time { color: var(--ink-muted); font-size: 13px; margin-left: auto; }
      .status-list { list-style: none; margin: 0; padding: 0; }
      .status-row { align-items: center; border-top: 1px solid var(--line); display: grid; gap: 14px; grid-template-columns: auto minmax(0, 1fr) auto; padding: 16px 24px; }
      .status-row:first-child { border-top: 0; }
      .status-row strong { color: var(--ink); display: block; font-size: 15px; font-weight: 600; }
      .status-row small { color: var(--ink-muted); display: block; font-size: 13px; line-height: 1.5; }
      .status-dot { border-radius: 50%; display: inline-block; flex: none; height: 10px; width: 10px; }
      .status-dot.up { background: var(--success); box-shadow: 0 0 0 4px var(--success-surface); }
      .status-dot.down { background: var(--error); box-shadow: 0 0 0 4px var(--error-surface); }
      .status-dot.warn { background: var(--warning); box-shadow: 0 0 0 4px var(--line); }
      .status-upstream { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); overflow: hidden; }
      .status-word.warn { color: var(--ink-muted); }
      .status-word { font-size: 13px; font-weight: 600; }
      .status-days { display: flex; gap: 2px; height: 34px; }
      .status-day { border-radius: 2px; flex: 1 1 0; max-width: 12px; min-width: 2px; }
      .status-day.up { background: var(--success); }
      .status-day.warn { background: var(--warning); }
      .status-day.down { background: var(--error); }
      .status-day.none { background: var(--line); }
      .status-days-key { color: var(--ink-muted); font-size: 13px; }
      .status-incidents { padding-left: 20px; }
      .status-word.up { color: var(--success); }
      .status-word.down { color: var(--error); }
      @media (max-width: 600px) { .status-head, .status-row { padding-left: 16px; padding-right: 16px; } .status-head time { margin-left: 0; width: 100%; } }`
  });
}

/** @param {string} origin
 * @param {Env} [env] the live check, history and upstream feeds; if any of them throws, the page still
 * loads and says the live check did not run rather than failing.
 */
export async function statusPage(origin, env = /** @type {Env} */ ({}), look = {}) {
  try {
    const [current, history, upstream] = await Promise.all([
      serviceStatus(env),
      statusHistory(env),
      beforeDeadline(readUpstreamStatus(env)).catch(() => [])
    ]);
    return statusHtml(origin, current, history, upstream, look);
  } catch {
    return statusHtml(
      origin,
      {
        ok: false,
        status: "degraded",
        summary: "The live check didn’t finish",
        checkedAt: new Date().toISOString(),
        components: [
          { key: "website", name: "Website and API", status: "operational", detail: "Serving this page." },
          {
            key: "checks",
            name: "Live status check",
            status: "down",
            detail: "It didn’t finish just now. Reload in a minute, or read /api/status."
          }
        ],
        integrations: []
      },
      null,
      [],
      look
    );
  }
}
