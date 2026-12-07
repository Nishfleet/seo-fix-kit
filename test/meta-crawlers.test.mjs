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
