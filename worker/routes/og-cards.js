import { escapeHtml } from "../../shared/html.js";
import { secureHeaders } from "../lib/http.js";
import { CARD_FONT_PATH, cardFontSource } from "../lib/card-font.js";
import { selfRequest } from "../lib/self-fetch.js";

const OG_CARD_DESIGN = "4";
const MAX_PATH = 200;
const FALLBACK_IMAGE = "/og-image.png";

const SECTIONS = /** @type {Record<string, string>} */ ({
  about: "About",
  accessibility: "Accessibility",
  agencies: "For agencies",
  "ai-answer-readiness": "AI answers",
  "agent-skills": "Agent skills",
  "ai-prompts": "AI prompts",
  alternatives: "Alternatives",
  blog: "Blog",
  changelog: "Changelog",
  check: "Free tool",
  checks: "Checks",
  demo: "Sample report",
  docs: "Docs",
  dpa: "Legal",
  glossary: "Glossary",
  help: "Help",
  integrations: "Integrations",
  issues: "SEO problems",
  methodology: "Methodology",
  press: "Press",
  pricing: "Pricing",
  privacy: "Legal",
  proof: "Proof",
  "refund-policy": "Legal",
  refunds: "Legal",
  roadmap: "Roadmap",
  security: "Security",
  "seo-myths": "SEO myths",
  status: "Status",
  support: "Support",
  templates: "Template",
  terms: "Legal",
  tools: "Free tool",
  vs: "Comparison"
});

/** @param {string} value */
function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** @param {unknown} raw
 * @returns {string | null}
 */
export function ogCardPath(raw) {
  const path = String(raw ?? "");
  if (!path.startsWith("/") || path.startsWith("//") || path.length > MAX_PATH) return null;
  if (!/^\/[A-Za-z0-9\-._~/]*$/.test(path)) return null;
  if (path.split("/").some((part) => part === "." || part === "..")) return null;
  if (path === "/" || path.startsWith("/og/") || path.startsWith("/api/") || path.startsWith("/v1/")) return null;
  return path;
}

/** @param {string} value */
function hash(value) {
  let h = 2166136261;
  for (const char of value) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

/** @param {string} origin
 * @param {string} path
 * @param {string} title
 * @param {string} [description]
 */
export function ogCardUrl(origin, path, title, description = "") {
  const safe = ogCardPath(path);
  if (!safe) return `${origin}${FALLBACK_IMAGE}`;
  return `${origin}/og/card.png?path=${encodeURIComponent(safe)}&v=${ogCardVersion(title, description, safe)}`;
}

/** @param {string} title the shared og:title @param {string} [description] the shared og:description @param {string} [path] the page path, which sets the section label @returns {string} a version that changes when anything drawn on the card changes */
export function ogCardVersion(title, description = "", path = "") {
  const text = String(description || "")
    .replace(/\s+/g, " ")
    .trim();
  return hash(`${OG_CARD_DESIGN}#${title}#${text}#${ogCardSection(path)}`);
}

/** @param {string} path */
export function ogCardKey(path) {
  return `og-cards/${hash(path)}.png`;
}

/** @param {string} path */
export function ogCardSection(path) {
  const first = path.split("/")[1] || "";
  return SECTIONS[first] || (/^[a-z0-9-]+-seo-audit$/.test(first) ? "SEO audit" : "");
}

const DESCRIPTION_LINES = 4;
const DESCRIPTION_LINE_CHARS = 48;

/** @param {string} text @param {number} maxChars @returns {string[]} the leading whole sentences that fit in maxChars, or none, so the card never shows a sentence cut short */
export function cardSentences(text, maxChars) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];
  const sentences = [];
  for (const piece of clean.split(/(?<=[.!?]["')\]]?)\s+/)) {
    const last = sentences.length - 1;
    if (last >= 0 && /\b(e\.g|i\.e|vs|incl|approx|no)\.$/i.test(sentences[last])) sentences[last] += ` ${piece}`;
    else sentences.push(piece);
  }
  const fitted = [];
  let length = -1;
  for (const [index, sentence] of sentences.entries()) {
    const whole = /[.!?]["')\]]?$/.test(sentence) || index === sentences.length - 1;
    if (!whole || /(…|\.\.\.)$/.test(sentence)) break;
    if (length + 1 + sentence.length > maxChars) break;
    fitted.push(sentence);
    length += 1 + sentence.length;
  }
  return fitted;
}

/** @param {string} text @param {number} maxChars @returns {string} the leading whole sentences of the text that fit in maxChars, or "" */
export function cardDescription(text, maxChars) {
  return cardSentences(text, maxChars).join(" ");
}

const MIN_SECTION_GAP = 24;

export const FIT_CARD_SCRIPT = `(() => {
  const p = document.querySelector("p");
  if (!p) return 0;
  const brand = document.querySelector(".brand");
  const section = document.querySelector(".section");
  const fits = () =>
    p.scrollHeight <= p.clientHeight + 1 &&
    section.getBoundingClientRect().top - brand.getBoundingClientRect().bottom >= ${MIN_SECTION_GAP};
  let parts = p.querySelectorAll("span");
  while (parts.length && !fits()) {
    parts[parts.length - 1].remove();
    parts = p.querySelectorAll("span");
  }
  if (!parts.length) p.remove();
  return parts.length;
})()`;

/** @param {string} html
 */
export function sharedHead(html) {
  const head = html.slice(0, 24000);
  const title = head.match(/<meta property="og:title" content="([^"]*)"/)?.[1];
  const description = head.match(/<meta property="og:description" content="([^"]*)"/)?.[1] || "";
  if (!title) return null;
  return {
    raw: decodeEntities(title),
    title: decodeEntities(title)
      .replace(/\s+[-|–]\s+SEO Fix Kit$/, "")
      .trim(),
    description: decodeEntities(description).trim()
  };
}

const MARK = `<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">${[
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

/** @param {string} seed */
function crawlMap(seed) {
  let h = Number.parseInt(hash(seed), 36) || 1;
  const cells = [];
  for (let i = 0; i < 48; i += 1) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    const roll = h % 20;
    const tone = roll < 2 ? "warn" : roll < 5 ? "ok faint" : roll < 9 ? "ok soft" : "ok";
    cells.push(`<i class="${tone}"></i>`);
  }
  return `<div class="map" aria-hidden="true">${cells.join("")}</div>`;
}

/** @param {{ title: string, description?: string, path: string, origin?: string, font?: string }} input the page's shared title and description, its path, the site origin and the Inter font's source (a data: URL in production)
 */
export function ogCardHtml({ title, description = "", path, origin = "https://seofixkit.com", font = "" }) {
  const size = title.length > 70 ? 54 : title.length > 44 ? 62 : 72;
  const sentences = cardSentences(description, DESCRIPTION_LINES * DESCRIPTION_LINE_CHARS);
  const host = new URL(origin).host.replace(/^www\./, "");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      @font-face { font-family: "Inter Card"; src: url("${font || `${origin}${CARD_FONT_PATH}`}") format("woff2"); font-weight: 100 900; font-display: block; }
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
      body { background: #f6f4ee; color: #0b0f0d; display: grid; font-family: "Inter Card", Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; grid-template-columns: 1fr 264px; gap: 56px; padding: 64px 72px; }
      .main { display: flex; flex-direction: column; min-width: 0; }
      .brand { align-items: center; display: flex; font-size: 26px; font-weight: 700; gap: 14px; letter-spacing: -0.01em; }
      .section { color: #0f7a56; font-size: 24px; font-weight: 650; letter-spacing: 0; margin: auto 0 18px; }
      h1 { -webkit-box-orient: vertical; -webkit-line-clamp: 3; display: -webkit-box; font-size: ${size}px; font-weight: 700; letter-spacing: -0.03em; line-height: 1.06; margin: 0; overflow: hidden; padding-bottom: 0.12em; text-wrap: balance; }
      p { -webkit-box-orient: vertical; -webkit-line-clamp: ${DESCRIPTION_LINES}; color: #4c5a53; display: -webkit-box; font-size: 26px; line-height: 1.38; margin: 22px 0 0; overflow: hidden; }
      .url { color: #5b6b63; font-size: 22px; font-weight: 500; margin-top: 34px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .url b { color: #0b0f0d; font-weight: 600; }
      .side { align-self: end; }
      .map { display: grid; gap: 10px; grid-template-columns: repeat(6, 1fr); }
      .map i { aspect-ratio: 1; border-radius: 7px; display: block; }
      .map .ok { background: #0f7a56; opacity: 0.88; }
      .map .soft { opacity: 0.55; }
      .map .faint { opacity: 0.28; }
      .map .warn { background: #d6b15f; opacity: 0.9; }
    </style>
  </head>
  <body>
    <div class="main">
      <div class="brand">${MARK}<span>SEO Fix Kit</span></div>
      <div class="section">${escapeHtml(ogCardSection(path))}</div>
      <h1>${escapeHtml(title)}</h1>
      ${sentences.length ? `<p>${sentences.map((sentence, index) => `<span>${index ? " " : ""}${escapeHtml(sentence)}</span>`).join("")}</p>` : ""}
      <div class="url"><b>${escapeHtml(host)}</b>${escapeHtml(path)}</div>
    </div>
    <div class="side">${crawlMap(path)}</div>
  </body>
</html>`;
}

/** @param {any} env
 * @param {string} origin
 * @param {string} path
 */
export async function listedInSitemap(env, origin, path) {
  const sitemap = await Promise.resolve(selfRequest(env, `${origin}/sitemap.xml`)).catch(() => null);
  if (!sitemap || sitemap.status !== 200) return false;
  const xml = await sitemap.text();
  return xml.includes(`<loc>${origin}${path}</loc>`);
}

/** @param {any} env @param {string} html */
async function renderCard(env, html) {
  let browser = null;
  try {
    browser = await (await import("@cloudflare/puppeteer")).default.launch(env.BROWSER);
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 630 });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate("document.fonts.ready").catch(() => {});
    await page.evaluate(FIT_CARD_SCRIPT);
    return await page.screenshot({ type: "png" });
  } finally {
    await browser?.close?.().catch(() => {});
  }
}

/** @param {Request} request
 * @param {any} env
 * @param {string} origin
 */
export async function serveOgCard(request, env, origin) {
  const fallback = () => Response.redirect(`${origin}${FALLBACK_IMAGE}`, 302);
  const path = ogCardPath(new URL(request.url).searchParams.get("path"));
  if (!path) return fallback();
  const page = await Promise.resolve(selfRequest(env, `${origin}${path}`)).catch(() => null);
  if (!page || page.status !== 200 || !String(page.headers.get("content-type") || "").includes("text/html")) {
    return fallback();
  }
  const shared = sharedHead(await page.text());
  if (!shared) return fallback();
  const version = ogCardVersion(shared.raw, shared.description, path);
  const key = ogCardKey(path);
  const headers = secureHeaders({
    "content-type": "image/png",
    "cache-control": "public, max-age=86400, stale-while-revalidate=604800"
  });
  const cached = await env.REPORTS?.get(key).catch(() => null);
  if (cached?.customMetadata?.version === version) return new Response(cached.body, { headers });
  if (!env.BROWSER || !(await listedInSitemap(env, origin, path))) return fallback();
  try {
    const png = await renderCard(
      env,
      ogCardHtml({
        title: shared.title,
        description: shared.description,
        path,
        origin,
        font: await cardFontSource(env, origin)
      })
    );
    await env.REPORTS?.put(key, png, { httpMetadata: { contentType: "image/png" }, customMetadata: { version } }).catch(
      () => {}
    );
    return new Response(png, { headers });
  } catch {
    return fallback();
  }
}
