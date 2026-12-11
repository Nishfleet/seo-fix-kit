import assert from "node:assert/strict";
import test from "node:test";
import { robotsAccess } from "../shared/robots-access.js";
import { classifyCrawler, purposeOf } from "../shared/log-file-analysis.js";
import { CRAWLER_ENGINES } from "../shared/crawl-referral.js";

const robots = (body) => ({ ok: true, url: "https://s.example/robots.txt", body });

test("blocking Meta's training crawler leaves Meta AI search open, and blocking the search crawler is flagged", () => {
  const training = robotsAccess(robots("User-agent: meta-externalagent\nDisallow: /\n"), "https://s.example/");
  assert.ok(training.blockedTrainingBots.some((bot) => bot.agent === "Meta-ExternalAgent"));
  assert.ok(!training.blockedAnswerBots.some((bot) => bot.agent === "meta-webindexer"));
  const search = robotsAccess(robots("User-agent: meta-webindexer\nDisallow: /\n"), "https://s.example/");
  assert.ok(
    search.blockedAnswerBots.some((bot) => bot.agent === "meta-webindexer" && bot.product === "Meta AI search")
  );
});

test("Meta's search indexer and user fetcher are told apart in logs", () => {
  assert.equal(
    classifyCrawler("meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)").name,
    "Meta-WebIndexer"
  );
  assert.equal(classifyCrawler("meta-externalfetcher/1.1").name, "Meta-ExternalFetcher");
  assert.equal(purposeOf("Meta-WebIndexer"), "ai-search");
  assert.equal(purposeOf("Meta-ExternalFetcher"), "user");
  assert.equal(CRAWLER_ENGINES["Meta-WebIndexer"], "Meta AI");
});

test("a missing robots.txt (404, 410, 403) allows every crawler, while 429 and 5xx stay unchecked", () => {
  for (const status of [404, 410, 403]) {
    const access = robotsAccess(
      { ok: false, status, url: "https://s.example/robots.txt", body: "<html>Not found</html>" },
      "https://s.example/page"
    );
    assert.ok(access, `status ${status} gives a result`);
    assert.equal(access.path, "/page");
    assert.ok(access.search.length > 0 && access.search.every((bot) => bot.allowed));
    assert.ok(access.ai.length > 0 && access.ai.every((bot) => bot.allowed));
    assert.deepEqual(access.blockedSearch, []);
    assert.deepEqual(access.blockedAnswerBots, []);
    assert.deepEqual(access.sitemaps, []);
  }
  for (const status of [429, 500, 503, 0]) {
    assert.equal(robotsAccess({ ok: false, status, body: "" }, "https://s.example/"), null, `status ${status}`);
  }
});
