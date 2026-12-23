import test from "node:test";
import assert from "node:assert/strict";
import { classifyCrawler, purposeFunnel, rangesFromPublishedJson, ipInRanges } from "../shared/log-file-analysis.js";

test("Claude, Perplexity-User, Google-Agent and OAI-AdsBot are recognised and verifiable", () => {
  assert.equal(
    classifyCrawler("Mozilla/5.0; compatible; OAI-AdsBot/1.0; +https://openai.com/adsbot").name,
    "OAI-AdsBot"
  );
  assert.equal(classifyCrawler("Claude-User/1.0").ranges, "anthropic");
  assert.equal(classifyCrawler("Perplexity-User/1.0").ranges, "perplexity-user");
  assert.equal(classifyCrawler("Google-Agent").ranges, "google-user-agents");
  const anthropic = rangesFromPublishedJson({ prefixes: ["160.79.104.0/23", { ip_prefix: "34.1.2.3" }] });
  assert.ok(ipInRanges("160.79.105.7", anthropic));
  assert.ok(ipInRanges("34.1.2.3", anthropic));
  assert.ok(!ipInRanges("34.1.2.4", anthropic));
  assert.equal(rangesFromPublishedJson(["10.0.0.0/8"]).length, 1);
  const funnel = purposeFunnel([{ crawler: "OAI-AdsBot", path: "/", hits: 3 }]);
  assert.deepEqual(funnel.totals, { search: 0, training: 0, "ai-search": 0, user: 0 });
});

test("Google's other crawlers and fetchers are not counted as people", async () => {
  const { classifyCrawler } = await import("../shared/log-file-analysis.js");
  assert.equal(
    classifyCrawler("Mozilla/5.0 (compatible; GoogleDocs; apps-spreadsheets; +http://docs.google.com)")?.name,
    "Google special-case crawlers"
  );
  assert.equal(classifyCrawler("Mozilla/5.0 (Linux; Android 6.0.1) pageburst")?.name, "Google special-case crawlers");
  assert.equal(classifyCrawler("AdsBot-Google (+http://www.google.com/adsbot.html)")?.name, "Google ads checkers");
  assert.equal(classifyCrawler("Googlebot-Image/1.0")?.name, "Google product crawlers");
  assert.equal(
    classifyCrawler("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")?.name,
    "Googlebot"
  );
  assert.equal(classifyCrawler("Mozilla/5.0 (Windows NT 10.0) Chrome/130"), null);
});

test("Google's special-case crawlers and user-triggered fetchers get their own class", async () => {
  const { classifyCrawler, CRAWLER_RANGE_SOURCES } = await import("../shared/log-file-analysis.js");
  for (const agent of ["Google-Calendar-Importer", "Mozilla/5.0 (compatible; Google-Cloud-Tasks)", "GoogleImageProxy"])
    assert.equal(classifyCrawler(agent)?.purpose, "user");
  assert.ok(CRAWLER_RANGE_SOURCES["google-special-or-user"]);
});

test("the site owner's own Lighthouse runs are not counted as Google crawler hits", async () => {
  const { classifyCrawler } = await import("../shared/log-file-analysis.js");
  assert.equal(
    classifyCrawler("Mozilla/5.0 (Linux; Android 11) Chrome/130 Mobile Safari/537.36 Chrome-Lighthouse"),
    null
  );
});
