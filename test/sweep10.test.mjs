import assert from "node:assert/strict";
import test from "node:test";
import { regionalCrawlersFor, robotsAccess } from "../shared/robots-access.js";
import { countWords, displayWidth, hasWideCharacters } from "../shared/word-count.js";

test("Chinese, Japanese and Thai text is counted in words, not spaces", () => {
  const japanese = "東京の天気は今日とても良いです。明日は雨が降るでしょう。".repeat(20);
  assert.ok(countWords(japanese) > 200, `got ${countWords(japanese)}`);
  assert.ok(countWords("我们的产品帮助企业提高搜索排名和网站流量".repeat(10)) > 50);
  assert.ok(countWords("ภาษาไทยไม่มีการเว้นวรรคระหว่างคำ") > 3);
  assert.equal(countWords("Plain English words here"), 4);
  assert.equal(countWords("  "), 0);
});

test("title width counts CJK characters as two Latin letters", () => {
  assert.equal(displayWidth("SEO"), 3);
  assert.equal(displayWidth("東京"), 4);
  assert.equal(hasWideCharacters("東京 SEO"), true);
  assert.ok(displayWidth("東京で一番おいしいラーメン屋さんのランキングと口コミ情報まとめ2026年最新版") > 65);
});

test("regional search crawlers are checked for the site's audience only", () => {
  assert.deepEqual(
    regionalCrawlersFor("en-GB").map((bot) => bot.agent),
    ["Applebot", "Slurp"]
  );
  assert.ok(regionalCrawlersFor("zh-CN").some((bot) => bot.agent === "Baiduspider"));
  assert.ok(regionalCrawlersFor("ko").some((bot) => bot.agent === "Yeti"));
  const access = robotsAccess(
    {
      ok: true,
      url: "https://acme.com/robots.txt",
      body: "User-agent: Applebot\nDisallow: /\n\nUser-agent: *\nAllow: /"
    },
    "https://acme.com/"
  );
  assert.deepEqual(
    access.blockedRegionalSearch.map((bot) => bot.agent),
    ["Applebot"]
  );
  const allBlocked = robotsAccess(
    { ok: true, url: "https://acme.com/robots.txt", body: "User-agent: *\nDisallow: /" },
    "https://acme.com/"
  );
  assert.deepEqual(allBlocked.blockedRegionalSearch, []);
});

test("removed pages that redirect to the homepage are recognised, normal home links are not", async () => {
  const { redirectsToHomepage } = await import("../shared/audit-engine.js");
  assert.equal(redirectsToHomepage("https://acme.com/old-product", "https://acme.com/"), true);
  assert.equal(redirectsToHomepage("https://acme.com/blog/2019/post/", "https://acme.com/"), true);
  assert.equal(redirectsToHomepage("https://acme.com/index.html", "https://acme.com/"), false);
  assert.equal(redirectsToHomepage("https://acme.com/logout", "https://acme.com/"), false);
  assert.equal(redirectsToHomepage("https://acme.com/en/", "https://acme.com/"), false);
  assert.equal(redirectsToHomepage("https://acme.com/old", "https://acme.com/new"), false);
  assert.equal(redirectsToHomepage("https://acme.com/old", "https://other.com/"), false);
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
