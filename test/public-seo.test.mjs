import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import robotsParser from "robots-parser";
import { ROOT_PUBLIC_LASTMODS, ROOT_UNDATED_PATHS, publicSitemapPaths } from "../shared/root-sitemap.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";
import { ORIGIN, renderPublic, renderSitemapPages } from "./support/public-site.mjs";

const pages = await renderSitemapPages();
const homepage = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const viteConfig = readFileSync(new URL("../vite.config.js", import.meta.url), "utf8");
const BUILT_ASSETS = new Set([
  "/tokens.css",
  "/new-look-site.css",
  ...[...viteConfig.matchAll(/"([\w-]+\.js)": "(?:shared|src)\//g)].map(([, name]) => `/${name}`)
]);
const SPA_ROUTES = new Set(["/", "/beta"]);
const LINKED_ONLY_WITH_REPORT_DOMAINS = new Set(["/docs/report-domains"]);

const meta = (html, attribute, name) =>
  html.match(new RegExp(`<meta\\s+${attribute}="${name}"\\s+content="([^"]*)"`))?.[1] ?? null;
const ldBlocks = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(([, json]) => json);
const nodes = (value) =>
  Array.isArray(value)
    ? value.flatMap(nodes)
    : value && typeof value === "object"
      ? [value, ...Object.values(value).flatMap(nodes)]
      : [];

test("every page in the sitemap is a 200 that can be indexed, with its own title, description and canonical", () => {
  const titles = new Map([[homepage.match(/<title>([^<]*)<\/title>/)[1], "/"]]);
  const descriptions = new Map([[meta(homepage, "name", "description"), "/"]]);
  assert.match(homepage, /<link rel="canonical" href="https:\/\/seofixkit\.com\/" \/>/);
  for (const [path, { status, html, headers }] of pages) {
    assert.equal(status, 200, path);
    assert.doesNotMatch(headers.get("x-robots-tag") || "", /noindex|none/, path);
    assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/, path);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = meta(html, "name", "description");
    assert.ok(title && description, path);
    assert.ok(!titles.has(title), `${path} repeats the title of ${titles.get(title)}`);
    assert.ok(!descriptions.has(description), `${path} repeats the description of ${descriptions.get(description)}`);
    titles.set(title, path);
    descriptions.set(description, path);
    assert.match(html, new RegExp(`<link rel="canonical" href="${ORIGIN}${path}" />`), path);
  }
});

const REAL_PROFILES = ["https://github.com/Nishfleet/seo-fix-kit"];

test("the home page's Organization links the profiles we really own with sameAs", () => {
  const organization = ldBlocks(homepage)
    .flatMap((json) => nodes(JSON.parse(json)))
    .find((node) => node["@type"] === "Organization");
  assert.deepEqual(organization?.sameAs, REAL_PROFILES);
});

test("every sitemap page has Open Graph and Twitter tags and valid structured data, with no invented profiles", () => {
  for (const [path, { html }] of [...pages, ["/", { html: homepage }]]) {
    const url = path === "/" ? `${ORIGIN}/` : `${ORIGIN}${path}`;
    for (const name of ["og:title", "og:description", "og:image"])
      assert.ok(meta(html, "property", name), `${path} ${name}`);
    assert.equal(meta(html, "property", "og:url"), url, path);
    assert.equal(meta(html, "name", "twitter:card"), "summary_large_image", path);
    const blocks = ldBlocks(html);
    assert.ok(blocks.length > 0, path);
    assert.deepEqual(structuredDataProblems(blocks), [], path);
    for (const node of blocks.flatMap((json) => nodes(JSON.parse(json)))) {
      if (node["@type"] === "Organization")
        for (const profile of [node.sameAs || []].flat())
          assert.ok(REAL_PROFILES.includes(profile), `${path} lists a profile we don't own: ${profile}`);
    }
  }
});

test("every sitemap page shares a description of whole sentences that fits a link preview", () => {
  const unescape = (text) =>
    text
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  for (const [path, { html }] of [...pages, ["/", { html: homepage }]]) {
    for (const [attribute, name] of [
      ["property", "og:description"],
      ["name", "description"]
    ]) {
      const description = unescape(meta(html, attribute, name) ?? "");
      assert.ok(description.length <= 165, `${path} ${name} is ${description.length} characters`);
      assert.match(description, /[.!?]["”’)]?$/, `${path} ${name} ends mid-sentence: ${description}`);
    }
  }
});

test("every internal link on a sitemap page resolves", async () => {
  const targets = new Map();
  for (const [path, { html }] of pages) {
    const markup = html.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/g, "<pre></pre>");
    for (const [, raw] of markup.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const href = raw.replace(/&amp;/g, "&").replace(ORIGIN, "");
      if (!href.startsWith("/") || href.startsWith("//")) continue;
      const target = href.split("#")[0].split("?")[0] || "/";
      if (!targets.has(target)) targets.set(target, path);
    }
  }
  assert.ok(targets.size > 200);
  for (const [target, from] of targets) {
    if (SPA_ROUTES.has(target) || BUILT_ASSETS.has(target)) continue;
    if (/\.\w+$/.test(target) && existsSync(new URL(`../public${target}`, import.meta.url))) continue;
    const { status } = await renderPublic(target);
    assert.ok(status < 400, `${from} links to ${target}, which answers ${status}`);
  }
});

test("every sitemap page is linked from at least one other page, so none is an orphan", async () => {
  const anchors = (html) =>
    [...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)]
      .map(([, raw]) => raw.replace(/&amp;/g, "&").replace(ORIGIN, ""))
      .filter((href) => href.startsWith("/") && !href.startsWith("//"))
      .map((href) => href.split("#")[0].split("?")[0] || "/");
  const crawled = new Map([...pages].map(([path, { html }]) => [path, html]));
  crawled.set("/", homepage);
  for (const html of [...crawled.values()]) {
    for (const target of anchors(html)) {
      if (crawled.has(target) || SPA_ROUTES.has(target) || /\.\w+$/.test(target)) continue;
      const page = await renderPublic(target);
      crawled.set(target, page.status === 200 ? page.html : "");
    }
  }
  const inbound = new Map([...pages.keys()].map((path) => [path, 0]));
  for (const [from, html] of crawled) {
    for (const target of anchors(html))
      if (target !== from && inbound.has(target)) inbound.set(target, inbound.get(target) + 1);
  }
  assert.deepEqual(
    [...inbound]
      .filter(([path, count]) => count === 0 && !LINKED_ONLY_WITH_REPORT_DOMAINS.has(path))
      .map(([path]) => path),
    []
  );
});

test("every public page is served with security headers", () => {
  for (const [path, { headers }] of pages) {
    assert.match(headers.get("content-security-policy") || "", /default-src|script-src/, path);
    assert.equal(headers.get("x-content-type-options"), "nosniff", path);
    assert.match(headers.get("strict-transport-security") || "", /max-age=\d{7,}/, path);
    assert.ok(headers.get("referrer-policy"), path);
    assert.ok(headers.get("permissions-policy"), path);
    assert.ok(headers.get("x-frame-options") || /frame-ancestors/.test(headers.get("content-security-policy")), path);
  }
});

test("robots.txt points at the sitemap and lets search engines read every page in it, each with a real lastmod", async () => {
  const robotsTxt = (await renderPublic("/robots.txt")).html;
  assert.match(robotsTxt, /^Sitemap: https:\/\/seofixkit\.com\/sitemap\.xml$/m);
  const robots = robotsParser(`${ORIGIN}/robots.txt`, robotsTxt);
  const sitemap = (await renderPublic("/sitemap.xml")).html;
  const entries = [
    ...sitemap.matchAll(/<url><loc>https:\/\/seofixkit\.com([^<]*)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)
  ];
  assert.equal(entries.length, publicSitemapPaths().length + ROOT_UNDATED_PATHS.length);
  for (const [, path, lastmod] of entries) {
    for (const agent of ["Googlebot", "Bingbot", "OAI-SearchBot"])
      assert.ok(robots.isAllowed(`${ORIGIN}${path}`, agent), path);
    if (ROOT_UNDATED_PATHS.includes(path)) continue;
    assert.equal(lastmod, ROOT_PUBLIC_LASTMODS[path], path);
    assert.ok(Date.parse(lastmod) <= Date.now() + 60_000, `${path} lastmod is in the future`);
  }
});
