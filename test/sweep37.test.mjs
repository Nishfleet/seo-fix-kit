import assert from "node:assert/strict";
import test from "node:test";
import { canonicalTargetFindings, robotsRules } from "../shared/site-audit-rules.js";

const page = (url, { canonical = url, robots = "" } = {}) => {
  const facts = { canonical, robots, finalUrl: url };
  return { url, finalUrl: url, status: 200, headers: {}, static: facts, rendered: facts };
};
const TITLE = "Canonical points to a page that cannot be indexed";

test("a canonical to a noindexed, re-canonicalised or robots-blocked page is flagged", () => {
  const pages = [
    page("https://s.example/a", { canonical: "https://s.example/b" }),
    page("https://s.example/b", { robots: "noindex, follow" }),
    page("https://s.example/c", { canonical: "https://s.example/d" }),
    page("https://s.example/d", { canonical: "https://s.example/e" }),
    page("https://s.example/e"),
    page("https://s.example/f", { canonical: "https://s.example/private/g" }),
    page("https://s.example/private/g")
  ];
  const rules = robotsRules({
    ok: true,
    url: "https://s.example/robots.txt",
    body: "User-agent: *\nDisallow: /private/\n"
  });
  const [finding] = canonicalTargetFindings(pages, rules);
  assert.equal(finding.title, TITLE);
  assert.match(finding.evidence, /^3 canonical targets/);
  assert.match(finding.evidence, /s\.example\/b \(Robots meta tag says noindex\)/);
  assert.match(finding.evidence, /Canonical points to/);
});

test("canonicals to indexable, self-canonical or uncrawled pages stay quiet", () => {
  const pages = [
    page("https://s.example/a?ref=x", { canonical: "https://s.example/a" }),
    page("https://s.example/a"),
    page("https://s.example/z", { canonical: "https://s.example/not-crawled" }),
    page("https://s.example/self-noindex", { robots: "noindex" })
  ];
  assert.deepEqual(canonicalTargetFindings(pages, null), []);
});

test("a declared favicon that fails, is a web page, isn't an image or is robots-blocked is reported", async () => {
  const { faviconProblem, speedFindings } = await import("../shared/speed-rules.js");
  const url = "https://s.example/icon.png";
  assert.match(faviconProblem({ url, probe: { status: 404 } }), /HTTP 404/);
  assert.match(faviconProblem({ url, probe: { status: 200, contentType: "text/html; charset=utf-8" } }), /web page/);
  assert.match(faviconProblem({ url, probe: { status: 200, contentType: "text/plain" } }), /isn't an image/);
  assert.match(
    faviconProblem({ url, probe: { status: 200, contentType: "image/png" }, allowed: false }),
    /robots\.txt/
  );
  assert.equal(faviconProblem({ url, probe: { status: 200, contentType: "image/x-icon" } }), "");
  assert.equal(faviconProblem({ url, probe: { status: null } }), "");
  const home = { url: "https://s.example/", finalUrl: "https://s.example/", status: 200, static: {}, rendered: {} };
  const titles = speedFindings({ pages: [home], faviconProblem: `${url} returns HTTP 404.` }).map((item) => item.title);
  assert.ok(titles.includes("Favicon can't be shown in Google"));
});

test("every public page in our own sitemap has a valid lastmod", async () => {
  const { ROOT_PUBLIC_PATHS, ROOT_PUBLIC_LASTMODS, rootSitemap } = await import("../shared/audit-engine.js");
  const missing = ROOT_PUBLIC_PATHS.filter((path) => !Number.isFinite(Date.parse(ROOT_PUBLIC_LASTMODS[path] || "")));
  assert.deepEqual(missing, [], "run npm run sitemap:refresh");
  assert.ok(!rootSitemap("https://seofixkit.com").includes("undefined"));
});
