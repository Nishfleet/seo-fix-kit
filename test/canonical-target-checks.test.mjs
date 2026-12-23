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
