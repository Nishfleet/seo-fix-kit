import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { app } from "../worker/index.js";
import { homePage } from "../server/prerender.mjs";
import { NEW_LOOK_HEAD_SCRIPT } from "../worker/lib/new-look.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const MAX_HAS_RULES = 40;
const css = readFileSync(new URL("../src/design/new-look-site.css", import.meta.url), "utf8");
const ctx = { waitUntil() {}, passThroughOnException() {} };
const SHELL = `<!doctype html><html lang="en"><head><script>${NEW_LOOK_HEAD_SCRIPT}</script></head><body><div id="root"></div></body></html>`;

const get = async (path) =>
  (
    await app.fetch(
      new Request(`${ORIGIN}${path}`, { headers: { cookie: "sfk_look=new", accept: "text/html" } }),
      {
        WAITLIST_DB: createTestD1(),
        ASSETS: {
          fetch: async () =>
            new Response(SHELL, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } })
        }
      },
      ctx
    )
  ).text();

const bodyTag = (html) => html.match(/<body\b[^>]*>/)?.[0] ?? "";
const hasHeader = (html) => /<header class="site-header"/.test(html);

const workerFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? workerFiles(new URL(`${entry.name}/`, dir))
      : entry.name.endsWith(".js")
        ? [new URL(entry.name, dir)]
        : []
  );

test("the new look's site rules are scoped by a body attribute, not by searching the page for the header", () => {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(rules, /body:has\(\s*\.site-header\s*\)/);
  assert.doesNotMatch(rules, /:has\(\s*body \.site-header\s*\)/);
  const hasCount = rules.match(/:has\(/g)?.length ?? 0;
  assert.ok(hasCount <= MAX_HAS_RULES, `${hasCount} :has( selectors, at most ${MAX_HAS_RULES}`);
  assert.ok((rules.match(/body\[data-site-header\]/g) ?? []).length > 800);
});

test("every server template that draws the site header marks its body for the new look's site rules", () => {
  const files = workerFiles(new URL("../worker/", import.meta.url));
  let templates = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/<body\b[^>]*>\s*\$\{(siteHeader|maintenanceHeader)\(/g)) {
      templates += 1;
      assert.match(match[0], /<body\b[^>]*\sdata-site-header[\s>]/, `${file.pathname}: ${match[0]}`);
    }
    const headers = source.match(/\$\{(siteHeader|maintenanceHeader)\(/g)?.length ?? 0;
    const marked =
      source.match(/<body\b[^>]*\sdata-site-header[\s>][^$]*\$\{(siteHeader|maintenanceHeader)\(/g)?.length ?? 0;
    assert.equal(marked, headers, `${file.pathname}: each site header sits right under a marked body`);
  }
  assert.ok(templates >= 11);
});

test("pages with the site header carry the body mark in the new look and pages without it do not", async () => {
  for (const path of ["/docs/api", "/pricing", "/check", "/proof", "/status", "/privacy"]) {
    const html = await get(path);
    assert.ok(hasHeader(html), `${path} draws the site header`);
    assert.match(bodyTag(html), /\sdata-site-header[\s>]/, path);
  }
  const shell = await get("/beta/sites");
  assert.match(shell, /<div id="root">/);
  assert.ok(!hasHeader(shell));
  assert.doesNotMatch(bodyTag(shell), /data-site-header/);
});

test("the prerendered home marks its body only when it draws the site header", () => {
  const template = '<!doctype html><html lang="en"><head></head><body><div id="root"></div></body></html>';
  assert.match(homePage(template, '<header class="site-header"></header>'), /<body data-site-header>/);
  assert.match(homePage(template, "<main></main>"), /<body>/);
});

test("the site stylesheet never carries the same run of rules twice in a row", () => {
  const rules = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .map((rule) => rule.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const RUN = 6;
  const repeats = [];
  for (let size = RUN; size * 2 <= rules.length; size += 1) {
    for (let start = 0; start + size * 2 <= rules.length; start += 1) {
      const first = rules.slice(start, start + size).join("}");
      if (first === rules.slice(start + size, start + size * 2).join("}")) repeats.push(rules[start].slice(0, 80));
    }
    if (repeats.length) break;
  }
  assert.deepEqual(repeats, []);
});
