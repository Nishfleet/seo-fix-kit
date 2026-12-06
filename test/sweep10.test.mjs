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
    ["Applebot"]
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
