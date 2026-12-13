import assert from "node:assert/strict";
import test from "node:test";
import robotsParser from "robots-parser";
import { ownRobotsTxt } from "../shared/ai-access-policy.js";
import { ISSUE_LIBRARY } from "../shared/issue-library.js";
import { AI_CRAWLERS } from "../shared/robots-access.js";
import { SHOPIFY_AUDIT_SAMPLE } from "../shared/shopify-audit-sample.js";
import { ORIGIN, renderPublic, visibleText } from "./support/public-site.mjs";

const text = async (path) => visibleText((await renderPublic(path)).html);

test("the Shopify study's page counts fit its own sample", async () => {
  const page = await text("/shopify-seo-audit");
  const s = SHOPIFY_AUDIT_SAMPLE;
  assert.equal(s.pagesAudited, s.completed * s.pagesPerStore);
  const productAndCollection = s.completed * 2;
  const totals = [...page.matchAll(/(\d+) (?:audited )?product and collection pages|(\d+) such pages/g)];
  assert.ok(totals.length > 0);
  for (const [phrase, a, b] of totals) assert.equal(Number(a || b), productAndCollection, phrase);
  for (const [phrase, part, whole] of page.matchAll(/(\d+) of (?:the )?(\d+)\b/g)) {
    assert.ok(Number(part) <= Number(whole), phrase);
    assert.ok(Number(whole) <= s.pagesAudited, phrase);
  }
  assert.match(page, new RegExp(`Of the (\\d+) audited /products/ pages`));
  const products = Number(page.match(/Of the (\d+) audited \/products\/ pages/)[1]);
  assert.ok(products <= s.completed);
});

test("competitor facts are stated in the right currency, under the current name, and dated", async () => {
  const frog = await text("/vs/screaming-frog");
  assert.match(frog, /US\$279 a year on its pricing page in December 2026/);
  assert.doesNotMatch(frog, /£/);
  const ahrefs = await text("/vs/ahrefs-webmaster-tools");
  assert.match(ahrefs, /Ahrefs Free \(formerly Ahrefs Webmaster Tools; checked December 2026\)/);
  assert.match(ahrefs, /SEO Fix Kit vs Ahrefs Free/);
  assert.match(await text("/methodology"), /published claims and prices, checked in December 2026/);
});

test("the AI crawler issue page gives the same advice our own robots.txt follows", () => {
  const issue = ISSUE_LIBRARY.find((item) => item.slug === "ai-crawlers-blocked");
  const robots = robotsParser(`${ORIGIN}/robots.txt`, ownRobotsTxt(ORIGIN));
  const named = (line) => AI_CRAWLERS.filter((bot) => new RegExp(`\\b${bot.agent}\\b`).test(line));
  const [allow, training] = issue.fix;
  assert.ok(named(allow).length >= 4);
  for (const bot of named(allow)) {
    assert.equal(bot.purpose, "answers", `${bot.agent} is told to be allowed for AI answers`);
    assert.ok(robots.isAllowed(`${ORIGIN}/`, bot.agent), `our robots.txt allows ${bot.agent}`);
  }
  assert.ok(named(training).length >= 4);
  for (const bot of named(training)) {
    assert.equal(bot.purpose, "training", bot.agent);
    assert.equal(robots.isAllowed(`${ORIGIN}/`, bot.agent), false, `our robots.txt blocks ${bot.agent}`);
  }
  assert.match(training, /choice|Decide/);
  assert.match(issue.why, /blocking them is a choice/);
});

test("issue pages cite a source about their own topic", () => {
  const h1 = ISSUE_LIBRARY.find((item) => item.slug === "missing-h1");
  assert.doesNotMatch(h1.source, /title-link/, "the title link doc is about titles, not headings");
  assert.match(h1.source, /seo-starter-guide|headings/);
});
