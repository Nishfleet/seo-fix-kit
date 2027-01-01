import { forCount } from "../../shared/for-count.js";
import { escapeHtml } from "../../shared/html.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { CARD_FONT_PATH, cardFontSource } from "../lib/card-font.js";
import { json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { notFoundHtml, publicAssetHead, siteFooter, siteHeader } from "./pages.js";

/** @typedef {{ id: string, owner_email: string, target_host: string }} BadgeRow A score_badges row */
/** @typedef {{ score: number, total_findings: number, created_at: string }} ScorePoint A score_history row */

const BADGE_ID = /^[a-f0-9]{20}$/;
const HISTORY_LIMIT = 12;

function newBadgeId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function badgeLinks(/** @type {string} */ origin, /** @type {string} */ id) {
  const pageUrl = `${origin}/score/${id}`;
  const imageUrl = `${origin}/badge/${id}.svg`;
  return {
    id,
    pageUrl,
    imageUrl,
    html: `<a href="${pageUrl}"><img src="${imageUrl}" alt="SEO score checked by SEO Fix Kit" width="150" height="24" /></a>`,
    markdown: `[![SEO score checked by SEO Fix Kit](${imageUrl})](${pageUrl})`
  };
}

/** @param {Env} env @param {string | undefined} id @returns {Promise<BadgeRow | null>} */
async function activeBadge(env, id) {
  if (!BADGE_ID.test(id || "")) return null;
  return env.WAITLIST_DB.prepare(
    `SELECT b.id, b.owner_email, b.target_host FROM score_badges b WHERE b.id = ? AND b.revoked_at IS NULL AND EXISTS (
      SELECT 1 FROM site_claims c WHERE c.owner_email = b.owner_email AND c.status = 'verified' AND c.revoked_at IS
      NULL AND c.host IN (b.target_host, 'www.' || b.target_host, CASE WHEN b.target_host LIKE 'www.%' THEN substr(b.target_host,
      5) END))`
  )
    .bind(id)
    .first();
}

async function scoreHistory(
  /** @type {Env} */ env,
  /** @type {Record<string, unknown>} */ badge,
  limit = HISTORY_LIMIT
) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT score, total_findings, created_at FROM score_history WHERE owner_email = ? AND target_host = ? AND
      served_error IS NULL ORDER BY created_at DESC, id DESC LIMIT ?`
  )
    .bind(badge.owner_email, badge.target_host, limit)
    .all();
  return /** @type {ScorePoint[]} */ (rows.results).reverse();
}

export function scoreTone(/** @type {number | null} */ score) {
  if (typeof score !== "number") return { color: "#5b6b63", label: "pending" };
  if (score >= 90) return { color: "#0f7a56", label: "good" };
  if (score >= 70) return { color: "#a86206", label: "ok" };
  return { color: "#c2410c", label: "needs work" };
}

const BADGE_MARK = `<g transform="translate(5 5) scale(.21875)"><rect width="64" height="64" rx="14" fill="#0f7a56"/><g fill="#fff">${[
  [10, 10, 0.22],
  [26, 10, 0.22],
  [42, 10, 1],
  [10, 26, 1],
  [26, 26, 0.22],
  [42, 26, 1],
  [10, 42, 0.22],
  [26, 42, 1],
  [42, 42, 0.22]
]
  .map(([x, y, o]) => `<rect x="${x}" y="${y}" width="12" height="12" rx="3.5"${o < 1 ? ` fill-opacity="${o}"` : ""}/>`)
  .join("")}</g></g>`;

/** @param {number | null} score @param {{ note?: string }} [options] */
export function badgeSvg(score, { note = "" } = {}) {
  const value = note || (typeof score === "number" ? `${score}/100` : "pending");
  const tone = note ? { color: "#5b6b63" } : scoreTone(score);
  const width = 150;
  const left = note ? 24 : 92;
  const right = width - left;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="24" viewBox="0 0 ${width} 24" role="img" aria-label="SEO Fix Kit score: ${value}">
  <title>SEO Fix Kit score: ${value}</title>
  <clipPath id="r"><rect width="${width}" height="24" rx="5"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${left}" height="24" fill="#0b1712"/>
    <rect x="${left}" width="${right}" height="24" fill="${tone.color}"/>
  </g>
  ${BADGE_MARK}
  <g fill="#fff" font-family="Inter,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" font-size="11" font-weight="600">
    ${
      note
        ? ""
        : `<text x="24" y="16">SEO Fix Kit</text>
    `
    }<text x="${left + right / 2}" y="16" text-anchor="middle">${value}</text>
  </g>
</svg>`;
}

const ownedReport = async (/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ reportId) =>
  env.WAITLIST_DB.prepare(`SELECT id, target_host FROM audit_reports WHERE id = ? AND owner_email = ?`)
    .bind(reportId, ownerEmail)
    .first();

export async function createScoreBadge(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const report = await ownedReport(env, access.ownerEmail, /** @type {string} */ (params.id));
  if (!report?.target_host) return json({ error: "Report not found." }, 404);
  const host = String(report.target_host);
  const verified = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS ok FROM site_claims WHERE owner_email = ? AND status = 'verified' AND revoked_at IS NULL AND host IN
      (?, ?) LIMIT 1`
  )
    .bind(access.ownerEmail, host, host.startsWith("www.") ? host.slice(4) : `www.${host}`)
    .first();
  if (!verified)
    return json({ error: `Verify that you own ${host} before you publish its score.`, code: "SITE_NOT_VERIFIED" }, 403);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO score_badges (id, owner_email, target_host, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner_email,
      target_host) DO UPDATE SET revoked_at = NULL`
  )
    .bind(newBadgeId(), access.ownerEmail, report.target_host, now)
    .run();
  const badge = await env.WAITLIST_DB.prepare(`SELECT id FROM score_badges WHERE owner_email = ? AND target_host = ?`)
    .bind(access.ownerEmail, report.target_host)
    .first();
  return jsonNoStore({
    ok: true,
    host: report.target_host,
    badge: badgeLinks(origin, /** @type {string} */ (/** @type {{ id?: unknown }} */ (badge).id))
  });
}

export async function getScoreBadgeForReport(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const report = await ownedReport(env, access.ownerEmail, /** @type {string} */ (params.id));
  if (!report?.target_host) return json({ error: "Report not found." }, 404);
  const badge = await env.WAITLIST_DB.prepare(
    `SELECT id FROM score_badges WHERE owner_email = ? AND target_host = ? AND revoked_at IS NULL`
  )
    .bind(access.ownerEmail, report.target_host)
    .first();
  return jsonNoStore({
    ok: true,
    host: report.target_host,
    badge: badge ? badgeLinks(origin, /** @type {string} */ (badge.id)) : null
  });
}

export async function revokeScoreBadge(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE score_badges SET revoked_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(new Date().toISOString(), params.id, access.ownerEmail)
    .run();
  if (!result.meta?.changes) return json({ error: "Badge not found." }, 404);
  await env.REPORTS?.delete(scoreCardKey(/** @type {string} */ (params.id))).catch(() => {});
  return jsonNoStore({ ok: true });
}

export async function serveBadgeSvg(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ file: string; }} */ params
) {
  const badge = await activeBadge(env, String(params.file || "").replace(/\.svg$/, ""));
  const [latest] = badge ? await scoreHistory(env, badge, 1).then((rows) => rows.slice(-1)) : [];
  return new Response(
    badge ? badgeSvg(latest ? Number(latest.score) : null) : badgeSvg(null, { note: "no longer shared" }),
    {
      status: badge ? 200 : 404,
      headers: secureHeaders({
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        "access-control-allow-origin": "*"
      })
    }
  );
}

/** @param {Request} request @param {any} env */
export async function maintenanceBadgeSvg(request, env) {
  const file = new URL(request.url).pathname.slice("/badge/".length);
  const served = await serveBadgeSvg(request, env, { file }).catch(() => null);
  if (served) return served;
  return new Response(badgeSvg(null, { note: "SEO score" }), {
    headers: secureHeaders({
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=60",
      "access-control-allow-origin": "*"
    })
  });
}

export function trendScale(/** @type {number[]} */ scores = []) {
  const clamp = (/** @type {number} */ value) => Math.max(0, Math.min(100, value));
  const low = clamp(Math.min(...scores));
  const high = clamp(Math.max(...scores));
  const span = Math.max(20, high - low);
  const floor = Math.max(0, Math.min(low - (span - (high - low)) / 2, 100 - span));
  return { floor, ceiling: floor + span };
}

function sparkline(/** @type {{ score: number }[]} */ points = []) {
  if (points.length < 2) return "";
  const width = 560;
  const height = 120;
  const pad = 8;
  const step = (width - pad * 2) / (points.length - 1);
  const { floor, ceiling } = trendScale(points.map((point) => point.score));
  const y = (/** @type {number} */ score) =>
    height - pad - ((Math.max(floor, Math.min(ceiling, score)) - floor) / (ceiling - floor)) * (height - pad * 2);
  const path = points.map(
    (point, index) => `${index ? "L" : "M"}${(pad + index * step).toFixed(1)},${y(point.score).toFixed(1)}`
  );
  const last = /** @type {{ score: number }} */ (points.at(-1));
  return `<svg class="score-trend" viewBox="0 0 ${width} ${height}" role="img" aria-label="Score over the last ${points.length} checks" preserveAspectRatio="none">
      <path d="${path.join(" ")}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    </svg><span class="score-trend-dot" style="left:calc(${(((pad + (points.length - 1) * step) / width) * 100).toFixed(2)}% - 6px);top:calc(${((y(last.score) / height) * 100).toFixed(2)}% - 6px)"></span>`;
}

export const formatDate = (/** @type {string | number | Date} */ value) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(value)
  );

function scoreSummary(/** @type {ScorePoint[]} */ points = []) {
  const latest = points.at(-1) || null;
  const first = points[0] || null;
  return {
    latest,
    first,
    score: latest ? Number(latest.score) : null,
    change: latest && first && points.length > 1 ? Number(latest.score) - Number(first.score) : 0
  };
}

const MARK_SVG = `<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">${[
  [0, 0, 0],
  [23, 0, 0],
  [46, 0, 1],
  [0, 23, 1],
  [23, 23, 0],
  [46, 23, 1],
  [0, 46, 0],
  [23, 46, 1],
  [46, 46, 0]
]
  .map(([x, y, on]) => `<rect x="${x}" y="${y}" width="18" height="18" rx="5" fill="${on ? "#0f7a56" : "#d3ebdf"}"/>`)
  .join("")}</svg>`;

const CARD_HOST_MAX = 44;

/** @param {string} host */
export function scoreCardHost(host = "") {
  const name = String(host)
    .toLowerCase()
    .replace(/^www\./, "");
  if (name.length <= CARD_HOST_MAX) return name;
  const labels = name.split(".");
  const keep =
    labels.length > 2 &&
    /** @type {string} */ (labels.at(-1)).length === 2 &&
    /** @type {string} */ (labels.at(-2)).length <= 3
      ? 3
      : 2;
  const domain = labels.slice(-keep).join(".");
  if (domain.length >= CARD_HOST_MAX - 4) return `…${domain.slice(-(CARD_HOST_MAX - 1))}`;
  return `${name.slice(0, CARD_HOST_MAX - domain.length - 1)}…${domain}`;
}

/** @param {{ host: string, points: ScorePoint[], origin?: string, font?: string }} input the site host, its score history, the site origin and the Inter font's source (a data: URL in production) */
export function scoreCardHtml({ host, points, origin = "https://seofixkit.com", font = "" }) {
  const { latest, first, score, change } = scoreSummary(points);
  const shownHost = scoreCardHost(host);
  const tone = scoreTone(score);
  const trendColor = change < 0 ? "#5b6b63" : "#0f7a56";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      @font-face { font-family: "Inter Card"; src: url("${font || `${origin}${CARD_FONT_PATH}`}") format("woff2"); font-weight: 100 900; font-display: block; }
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 1200px; height: 630px; }
      body { background: #f6f4ee; color: #0b0f0d; display: flex; flex-direction: column; font-family: "Inter Card", Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; justify-content: space-between; padding: 64px 72px; }
      .top { align-items: center; display: flex; gap: 18px; font-size: 30px; font-weight: 700; }
      .host { font-size: ${shownHost.length > 34 ? 36 : shownHost.length > 26 ? 46 : 64}px; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 36px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .row { align-items: flex-end; display: flex; gap: 40px; }
      .score { color: #0b0f0d; font-size: 220px; font-variant-numeric: tabular-nums; font-weight: 800; letter-spacing: -0.05em; line-height: 0.8; }
      .out { color: #5b6b63; font-size: 48px; font-weight: 600; margin-left: -24px; }
      .empty { color: #5b6b63; font-size: 72px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; }
      .change { background: #dcefe5; border-radius: 999px; color: #0f7a56; font-size: 36px; font-weight: 700; padding: 10px 26px; white-space: nowrap; }
      .foot { color: #5b6b63; display: flex; font-size: 28px; justify-content: space-between; }
      .tone { align-items: center; color: #5b6b63; display: inline-flex; font-size: 28px; font-weight: 600; gap: 12px; margin-bottom: 18px; white-space: nowrap; }
      .tone::before { background: ${tone.color}; border-radius: 50%; content: ""; height: 16px; width: 16px; }
      .trend { align-self: flex-end; color: ${trendColor}; height: 176px; margin-left: auto; min-width: 0; position: relative; width: 360px; }
      .trend svg { display: block; height: 100%; width: 100%; }
      .score-trend-dot { background: ${trendColor}; border: 3px solid #f6f4ee; border-radius: 50%; height: 12px; position: absolute; width: 12px; box-sizing: content-box; transform: translate(-3px, -3px); }
    </style>
  </head>
  <body>
    <div class="top">${MARK_SVG}<span>SEO Fix Kit</span></div>
    <div>
      <p class="host">${escapeHtml(shownHost)}</p>
      <div class="row">
        ${latest ? `<span class="score">${score}</span><span class="out">/100</span>` : `<span class="empty">No score yet</span>`}
        ${change > 0 ? `<span class="change">+${change} ${forCount(change, "point", "points")}</span>` : latest ? `<span class="tone">${tone.label === "ok" ? "Room to improve" : tone.label === "good" ? "Good" : "Needs work"}</span>` : ""}
        <div class="trend">${sparkline(points.map((point) => ({ score: Number(point.score) })))}</div>
      </div>
    </div>
    <div class="foot"><span>${
      change > 0 && first
        ? `SEO score since ${escapeHtml(formatDate(first.created_at))}`
        : latest
          ? "Latest SEO score"
          : "The first score appears after the next check"
    }</span><span>seofixkit.com</span></div>
  </body>
</html>`;
}

export function scorePageHtml(
  /** @type {string} */ origin,
  /** @type {{ id: string, host: string, points: ScorePoint[] }} */ { id, host, points }
) {
  const { latest, first, score, change } = scoreSummary(points);
  const tone = scoreTone(score);
  const pageUrl = `${origin}/score/${id}`;
  const shareText = latest
    ? change > 0
      ? `${host} went up ${change} ${forCount(change, "point", "points")} to ${score}/100 on SEO Fix Kit`
      : `${host} scores ${score}/100 on SEO Fix Kit`
    : `${host} is checked by SEO Fix Kit`;
  const title = `${host} SEO score${latest ? `: ${score}/100` : ""}`;
  const description = latest
    ? `${host} scored ${score}/100 in its latest SEO Fix Kit check on ${formatDate(latest.created_at)}${
        change > 0 ? `, up ${change} ${forCount(change, "point", "points")} since ${formatDate(first.created_at)}` : ""
      }.`
    : `${host} is checked by SEO Fix Kit. The first score appears after its next check.`;
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} | SEO Fix Kit</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="robots" content="noindex, follow" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:image" content="${pageUrl}/card.png?v=${scoreCardVersion(points)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escapeHtml(latest ? `${host}: SEO score ${score} out of 100` : `${host}, checked by SEO Fix Kit`)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="SEO Fix Kit" />
    <meta name="twitter:card" content="summary_large_image" />${publicAssetHead(origin)}
    <style>
      main { margin: 0 auto; max-width: 720px; min-width: 0; padding: clamp(40px, 7vw, 88px) 22px 72px; }
      .score-eyebrow { color: var(--ink-muted); font-size: 14px; font-weight: 600; letter-spacing: .04em; margin: 0 0 12px; text-transform: uppercase; }
      h1 { font-size: clamp(30px, 5vw, 44px); line-height: var(--leading-heading); margin: 0 0 24px; overflow-wrap: anywhere; }
      .score-card { border: 1px solid var(--line); border-radius: 16px; padding: clamp(20px, 4vw, 32px); background: var(--surface, #fff); }
      .score-big { align-items: baseline; display: flex; flex-wrap: wrap; gap: 8px 16px; margin: 0 0 8px; }
      .score-big strong { color: ${tone.color}; font-size: clamp(56px, 12vw, 88px); font-variant-numeric: tabular-nums; letter-spacing: -0.03em; line-height: 1; }
      .score-out { color: var(--ink-muted); font-size: 20px; }
      .score-change { background: color-mix(in srgb, #0f7a56 12%, transparent); border-radius: 999px; color: #0f7a56; font-size: 14px; font-weight: 600; padding: 4px 10px; white-space: nowrap; }
      .score-meta { color: var(--ink-soft); display: flex; flex-wrap: wrap; gap: 0 0.35em; margin: 0 0 20px; }
      .score-meta span { white-space: nowrap; }
      .score-trend { color: ${tone.color}; display: block; height: 120px; width: 100%; }
      .score-trend-wrap { position: relative; }
      .score-trend-dot { background: ${tone.color}; border: 2px solid #fff; border-radius: 50%; height: 10px; position: absolute; width: 10px; }
      .score-share { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
      .score-cta { margin-top: 32px; }
      .score-cta p { color: var(--ink-soft); margin: 0 0 16px; }
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <p class="score-eyebrow">Checked by SEO Fix Kit</p>
      <h1>${escapeHtml(host)}</h1>
      <section class="score-card" aria-label="Latest score">
        <p class="score-big"><strong>${latest ? score : "–"}</strong><span class="score-out">/100</span>${
          change > 0
            ? `<span class="score-change">+${change} since ${escapeHtml(formatDate(first.created_at))}</span>`
            : ""
        }</p>
        <p class="score-meta">${
          latest
            ? `<span>Latest check ${escapeHtml(formatDate(latest.created_at))} ·</span> <span>${Number(latest.total_findings)} open ${
                Number(latest.total_findings) === 1 ? "problem" : "problems"
              } ·</span> <span>${points.length} ${points.length === 1 ? "check" : "checks"} shown</span>`
            : "No checks yet."
        }</p>
        <div class="score-trend-wrap">${sparkline(points.map((point) => ({ score: Number(point.score) })))}</div>
      </section>
      <div class="score-share" aria-label="Share this score">
        <a class="btn btn-secondary btn-sm" href="https://x.com/intent/post?text=${encodeURIComponent(shareText)}&amp;url=${encodeURIComponent(pageUrl)}" target="_blank" rel="noopener">Share on X</a>
        <a class="btn btn-secondary btn-sm" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl)}" target="_blank" rel="noopener">Share on LinkedIn</a>
      </div>
      <div class="score-cta">
        <p>SEO Fix Kit loads every page in a real browser, finds what hurts rankings and AI answers, and hands you the fix.</p>
        <a class="btn btn-primary" href="${origin}/?ref=score-badge">Check your site free</a>
      </div>
    </main>
    ${siteFooter(origin)}
  </body>
</html>`;
}

async function renderScoreCard(/** @type {Env} */ env, /** @type {string} */ html) {
  let browser = null;
  try {
    browser = await (await import("@cloudflare/puppeteer")).default.launch(env.BROWSER);
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 630 });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate("document.fonts.ready").catch(() => {});
    return await page.screenshot({ type: "png" });
  } finally {
    await browser?.close?.().catch(() => {});
  }
}

const SCORE_CARD_DESIGN = "5";

export function scoreCardVersion(/** @type {ScorePoint[]} */ points = []) {
  let hash = 2166136261;
  for (const char of `${SCORE_CARD_DESIGN}#${points.map((point) => `${point.score}@${point.created_at}`).join("|")}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return (hash >>> 0).toString(36);
}

const scoreCardKey = (/** @type {string} */ id) => `score-cards/${id}.png`;

export async function serveScoreCard(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin
) {
  const fallback = () => Response.redirect(`${origin}/og-image.png`, 302);
  const badge = await activeBadge(env, params.id);
  if (!badge) return fallback();
  const points = await scoreHistory(env, badge);
  const version = scoreCardVersion(points);
  const key = scoreCardKey(badge.id);
  const headers = secureHeaders({
    "content-type": "image/png",
    "cache-control": "public, max-age=3600, stale-while-revalidate=86400"
  });
  const cached = await env.REPORTS?.get(key).catch(() => null);
  if (cached?.customMetadata?.version === version) return new Response(cached.body, { headers });
  if (!env.BROWSER) return fallback();
  try {
    const png = await renderScoreCard(
      env,
      scoreCardHtml({ host: badge.target_host, points, origin, font: await cardFontSource(env, origin) })
    );
    await env.REPORTS?.put(key, png, { httpMetadata: { contentType: "image/png" }, customMetadata: { version } }).catch(
      () => {}
    );
    return new Response(png, { headers });
  } catch {
    return fallback();
  }
}

export async function showScorePage(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin
) {
  const badge = await activeBadge(env, params.id);
  if (!badge) {
    return new Response(notFoundHtml(origin), {
      status: 404,
      headers: secureHeaders({
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex, nofollow"
      })
    });
  }
  const points = await scoreHistory(env, badge);
  return new Response(scorePageHtml(origin, { id: badge.id, host: badge.target_host, points }), {
    headers: secureHeaders({ "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600" })
  });
}
