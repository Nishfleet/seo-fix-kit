import assert from "node:assert/strict";
import test from "node:test";
import { robotsAccess } from "../shared/robots-access.js";
import {
  analyzeLogs,
  classifyCrawler,
  CRAWLER_RANGE_SOURCES,
  purposeOf,
  rangesFromPublishedJson
} from "../shared/log-file-analysis.js";
import { CRAWLER_ENGINES } from "../shared/crawl-referral.js";
import { aiAccessPolicy } from "../shared/ai-access-policy.js";

const robots = (body) => ({ ok: true, url: "https://s.example/robots.txt", body });
const SEARCHBOT =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amzn-SearchBot/0.1) Chrome/119.0.6045.214 Safari/537.36";
const USER =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amzn-User/0.1) Chrome/119.0.6045.214 Safari/537.36";

test("blocking Amazonbot is training only; blocking Amzn-SearchBot drops you from Alexa answers", () => {
  const training = robotsAccess(robots("User-agent: Amazonbot\nDisallow: /\n"), "https://s.example/");
  const amazonbot = training.blockedTrainingBots.find((bot) => bot.agent === "Amazonbot");
  assert.equal(amazonbot.product, "Amazon model training");
  assert.ok(!training.blockedAnswerBots.some((bot) => bot.agent.startsWith("Amzn-")));
  const search = robotsAccess(robots("User-agent: Amzn-SearchBot\nDisallow: /\n"), "https://s.example/");
  assert.ok(search.blockedAnswerBots.some((bot) => bot.agent === "Amzn-SearchBot" && /Alexa/.test(bot.product)));
});

test("Amazon's search crawler, user fetcher and Gemini Notebook are told apart in logs", () => {
  assert.equal(classifyCrawler(SEARCHBOT).name, "Amzn-SearchBot");
  assert.equal(classifyCrawler(USER).name, "Amzn-User");
  assert.equal(classifyCrawler("Amazonbot/0.1").name, "Amazonbot");
  assert.equal(purposeOf("Amzn-SearchBot"), "ai-search");
  assert.equal(purposeOf("Amzn-User"), "user");
  for (const ua of ["Google-GeminiNotebook", "Google-NotebookLM"]) {
    const crawler = classifyCrawler(`Mozilla/5.0 (compatible; ${ua})`);
    assert.equal(crawler.name, "Google-GeminiNotebook");
    assert.ok(crawler.ai && crawler.answers);
  }
  assert.equal(CRAWLER_ENGINES["Amzn-SearchBot"], "Alexa");
  assert.equal(CRAWLER_ENGINES["Google-GeminiNotebook"], "Gemini");
});

test("Amzn-User is a user fetcher in the access policy", () => {
  const { rows } = aiAccessPolicy({ crawlers: [{ crawler: "Amzn-User", hits: 500 }] });
  assert.equal(rows.find((row) => row.agent === "Amzn-User").kind, "user");
});

test("a real Google-Agent hit is verified against user-triggered-agents.json, not marked spoofed", () => {
  assert.ok(
    [CRAWLER_RANGE_SOURCES["google-user-agents"]].flat().some((url) => url.endsWith("/user-triggered-agents.json"))
  );
  const line = (ip) =>
    `${ip} - - [07/Dec/2026:06:00:00 +0000] "GET /pricing HTTP/1.1" 200 512 "-" "Mozilla/5.0 (compatible; Google-Agent)"`;
  const result = analyzeLogs([line("34.100.1.5"), line("203.0.113.9")].join("\n"), {
    report: { url: "https://s.example/" },
    ranges: {
      "google-user-agents": rangesFromPublishedJson({ prefixes: [{ ipv4Prefix: "34.100.0.0/16" }] }),
      "google-user-fetchers": rangesFromPublishedJson({ prefixes: [{ ipv4Prefix: "66.249.80.0/20" }] })
    }
  });
  const bot = result.bots.find((row) => row.name === "Google-Agent");
  assert.equal(bot.verified, 1);
  assert.equal(bot.spoofed, 1);
});
