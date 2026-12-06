import assert from "node:assert/strict";
import test from "node:test";
import { aiAccessPolicy } from "../shared/ai-access-policy.js";

const crawlers = [
  { crawler: "GPTBot", hits: 5000 },
  { crawler: "ClaudeBot", hits: 900 },
  { crawler: "Meta-ExternalAgent", hits: 3000 },
  { crawler: "CCBot", hits: 40 },
  { crawler: "PerplexityBot", hits: 600 },
  { crawler: "ChatGPT-User", hits: 80 }
];
const crawlToVisit = {
  engines: [
    { engine: "ChatGPT", crawls: 5080, visits: 50, ratio: 101.6 },
    { engine: "Claude", crawls: 900, visits: 0, ratio: null },
    { engine: "Meta AI", crawls: 3000, visits: 2, ratio: 1500 }
  ]
};

test("each AI bot is weighed by the visits its engine sends back", () => {
  const policy = aiAccessPolicy({
    crawlers,
    crawlToVisit,
    access: { blockedAnswerBots: [{ agent: "ChatGPT-User" }], blockedTrainingBots: [] }
  });
  const by = Object.fromEntries(policy.rows.map((row) => [row.agent, row]));
  assert.equal(by.GPTBot.action, "allow");
  assert.equal(by.ClaudeBot.action, "block");
  assert.match(by.ClaudeBot.reason, /not one visit/);
  assert.equal(by["Meta-ExternalAgent"].action, "block");
  assert.equal(by.CCBot.action, "allow");
  assert.equal(by.PerplexityBot.action, "allow_watch");
  assert.equal(by["ChatGPT-User"].action, "allow");
  assert.deepEqual(policy.changes, ["ChatGPT-User", "ClaudeBot", "Meta-ExternalAgent"]);
  assert.match(policy.robotsTxt, /User-agent: ClaudeBot\nUser-agent: Meta-ExternalAgent\nDisallow: \//);
  assert.match(policy.robotsTxt, /User-agent: ChatGPT-User[\s\S]*Allow: \//);
  assert.equal(policy.contentSignal, "Content-Signal: search=yes, ai-input=yes, ai-train=no");
  assert.deepEqual(policy.payPerCrawl, []);
});

test("on Cloudflare a costly training bot is charged instead of blocked, and no data changes nothing", () => {
  const policy = aiAccessPolicy({ crawlers, crawlToVisit, onCloudflare: true });
  assert.deepEqual(policy.payPerCrawl, ["ClaudeBot", "Meta-ExternalAgent"]);
  assert.doesNotMatch(policy.robotsTxt, /Disallow/);
  const empty = aiAccessPolicy({});
  assert.equal(empty.seen, 0);
  assert.deepEqual(empty.changes, []);
  assert.equal(empty.contentSignal, "Content-Signal: search=yes, ai-input=yes, ai-train=yes");
  for (const row of empty.rows) assert.ok(row.action === "allow", `${row.agent} stays allowed without data`);
});
