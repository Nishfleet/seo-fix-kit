import { ORIGIN, renderPublic, renderSitemapPages } from "./public-site.mjs";
import { structuredDataProblems } from "../../shared/site-audit-rules.js";
import { existsSync } from "node:fs";
const pages = await renderSitemapPages();
const titles = new Map(), descs = new Map();
const problems = [];
const hrefs = new Map();
for (const [path, { status, html, headers }] of pages) {
  if (status !== 200) problems.push(`${path} status ${status}`);
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
  const desc = html.match(/<meta name="description" content="([^"]*)"/)?.[1];
  if (!title) problems.push(`${path} no title`); else (titles.get(title) || titles.set(title, []).get(title)).push(path);
  if (!desc) problems.push(`${path} no desc`); else (descs.get(desc) || descs.set(desc, []).get(desc)).push(path);
  const canon = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
  if (canon !== ORIGIN + path) problems.push(`${path} canonical ${canon}`);
  for (const tag of ['property="og:title"', 'property="og:description"', 'property="og:url"', 'property="og:image"', 'name="twitter:card"']) if (!html.includes(tag)) problems.push(`${path} missing ${tag}`);
  const blocks = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const p = structuredDataProblems(blocks); if (p.length) problems.push(`${path} ld ${JSON.stringify(p).slice(0,200)}`);
  if (/"@type":"Organization"[^}]*sameAs/.test(html)) problems.push(`${path} org sameAs`);
  if (/noindex/.test(headers.get("x-robots-tag") || "") || /<meta name="robots" content="[^"]*noindex/.test(html)) problems.push(`${path} noindex in sitemap`);
  for (const h of ["content-security-policy", "x-content-type-options", "referrer-policy", "strict-transport-security", "x-frame-options", "permissions-policy"]) if (!headers.get(h)) problems.push(`${path} header ${h}`);
  for (const [, raw] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    let href = raw.replace(/&amp;/g, "&");
    if (href.startsWith(ORIGIN)) href = href.slice(ORIGIN.length) || "/";
    if (!href.startsWith("/") || href.startsWith("//")) continue;
    const clean = href.split("#")[0].split("?")[0];
    if (!hrefs.has(clean)) hrefs.set(clean, path);
  }
}
for (const [t, ps] of titles) if (ps.length > 1) problems.push(`dup title "${t}" ${ps.join(" ")}`);
for (const [t, ps] of descs) if (ps.length > 1) problems.push(`dup desc ${ps.join(" ")}`);
for (const [href, from] of hrefs) {
  if (!href) continue;
  if (/\.(css|js|png|svg|webp|woff2|ico|jpg|xml|txt|json|md|zip|csv|webmanifest)$/.test(href) && existsSync(`public${href}`)) continue;
  const r = await renderPublic(href);
  if (r.status >= 400) problems.push(`broken ${href} (from ${from}) ${r.status}`);
}
console.log(pages.size, hrefs.size); console.log(problems.join("\n"));
