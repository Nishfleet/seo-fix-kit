import assert from "node:assert/strict";
import test from "node:test";
import { probeSitemapUrls } from "../shared/audit/probes.js";
import { siteRuleFindings } from "../shared/site-audit-rules.js";

const ok = (url) => ({
  ok: true,
  status: 200,
  url,
  body: "<html><head><title>Post</title></head><body></body></html>"
});

test("a sitemap page that timed out or failed once under load is asked again before it counts as an error", async () => {
  const seen = [];
  const answers = {
    "https://a.example/one/": [null, 200],
    "https://a.example/two/": [500, 200],
    "https://a.example/three/": [200]
  };
  const fetchText = async (url) => {
    seen.push(url);
    const status = answers[url].shift();
    return status == null
      ? { ok: false, status: null, url, body: "", error: "aborted due to timeout" }
      : { ...ok(url), status };
  };
  const results = await probeSitemapUrls(Object.keys(answers), fetchText);
  assert.deepEqual(
    results.map((result) => result.status),
    [200, 200, 200]
  );
  assert.equal(seen.length, 5);
});

test("a sitemap page that never answers is left out of the error finding, and a real 404 stays in it", async () => {
  const fetchText = async (url) =>
    url.endsWith("/slow/")
      ? { ok: false, status: null, url, body: "", error: "timeout" }
      : { ...ok(url), ok: false, status: 404 };
  const urls = ["https://a.example/slow/", "https://a.example/gone/"];
  const results = await probeSitemapUrls(urls, fetchText);
  const sitemapProbes = results.map((result, position) => ({
    url: urls[position],
    finalUrl: result.url,
    status: result.status,
    ...(result.unanswered ? { unanswered: true } : {}),
    static: {},
    rendered: {}
  }));
  const findings = siteRuleFindings({ sitemapUrls: urls, sitemapProbes });
  const errors = findings.find((finding) => finding.title === "Sitemap lists URLs that return errors");
  assert.ok(errors);
  assert.match(errors.evidence, /^1 sitemap URL: https:\/\/a\.example\/gone\//);
});
