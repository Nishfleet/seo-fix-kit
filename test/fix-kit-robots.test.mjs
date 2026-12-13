import assert from "node:assert/strict";
import test from "node:test";

import robotsParser from "robots-parser";

import { buildFixKitFiles } from "../shared/fix-kit-files.js";
import { robotsAccess } from "../shared/robots-access.js";
import { SITES } from "./support/accuracy-corpus.mjs";
import { corpusEngine, startCorpus } from "./support/accuracy-harness.mjs";

const ORIGIN = "https://shop.example";

const access = (overrides = {}) => ({
  path: "/",
  sitemaps: [],
  search: [],
  ai: [],
  blockedSearch: [],
  blockedGoogleProducts: [],
  blockedRegionalSearch: [],
  blockedAnswerBots: [],
  blockedTrainingBots: [],
  ...overrides
});

const robotsOf = (report) => buildFixKitFiles(report).find((file) => /^robots/.test(file.path));

test("the robots fix names the sitemap the site already has, not a /sitemap.xml that 404s", () => {
  const file = robotsOf({
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    crawlerAccess: access(),
    sitemapUrl: `${ORIGIN}/sitemap-index.xml`,
    findings: [],
    pageSummaries: []
  });
  assert.ok(file);
  assert.match(file.content, /^Sitemap: https:\/\/shop\.example\/sitemap-index\.xml$/m);
  assert.doesNotMatch(file.content, /\/sitemap\.xml/);
});

test("the robots fix adds no Sitemap line when neither the site nor the kit has a sitemap", () => {
  const file = robotsOf({
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    crawlerAccess: access(),
    sitemapUrl: "",
    findings: [],
    pageSummaries: []
  });
  assert.ok(!file || !/Sitemap:/.test(file.content));
});

const SHARED_GROUP = [
  "User-agent: *",
  "Disallow: /admin/",
  "Disallow: /checkout/",
  "",
  "User-agent: GPTBot",
  "User-agent: OAI-SearchBot",
  "Disallow: /",
  "",
  `Sitemap: ${ORIGIN}/sitemap.xml`,
  ""
].join("\n");

const reportFor = (body) => ({
  origin: ORIGIN,
  url: `${ORIGIN}/`,
  crawlerAccess: robotsAccess({ ok: true, url: `${ORIGIN}/robots.txt`, body }, `${ORIGIN}/`),
  robotsTxt: { url: `${ORIGIN}/robots.txt`, body },
  sitemapUrl: `${ORIGIN}/sitemap.xml`,
  findings: [],
  pageSummaries: []
});

const allowed = (body, agent, path) => robotsParser(`${ORIGIN}/robots.txt`, body).isAllowed(`${ORIGIN}${path}`, agent);

test("the robots fix rewrites the whole file: it unblocks the answer bot only, and keeps the owner's other blocks", () => {
  const files = buildFixKitFiles(reportFor(SHARED_GROUP));
  const robots = files.find((file) => file.path === "robots.txt");
  const diff = files.find((file) => file.path === "robots.txt.diff");
  assert.ok(robots, "a full robots.txt is in the kit");
  assert.ok(diff, "the change is shown as a diff");
  assert.ok(!files.some((file) => file.path === "robots-additions.txt"));
  assert.equal(allowed(robots.content, "OAI-SearchBot", "/"), true);
  assert.equal(allowed(robots.content, "OAI-SearchBot", "/pricing"), true);
  assert.equal(allowed(robots.content, "OAI-SearchBot", "/admin/users"), false);
  assert.equal(allowed(robots.content, "OAI-SearchBot", "/checkout/pay"), false);
  assert.equal(allowed(robots.content, "GPTBot", "/"), false, "GPTBot stays blocked as the owner chose");
  assert.equal(allowed(robots.content, "Googlebot", "/admin/users"), false);
  assert.equal(allowed(robots.content, "Googlebot", "/"), true);
  assert.equal((robots.content.match(/^Sitemap:/gm) || []).length, 1);
  assert.match(diff.content, /^- User-agent: OAI-SearchBot$/m);
  assert.match(diff.content, /^\+ User-agent: OAI-SearchBot$/m);
  assert.match(diff.content, /^ {2}Disallow: \/admin\/$/m);
});

test("when * blocks the whole site, only the bots the finding names are let in, keeping private-area rules", () => {
  const body = "User-agent: *\nDisallow: /\nDisallow: /admin/\n";
  const report = reportFor(body);
  assert.deepEqual(
    report.crawlerAccess.blockedSearch.map((bot) => bot.agent),
    ["Googlebot", "Bingbot"]
  );
  const robots = buildFixKitFiles(report).find((file) => file.path === "robots.txt");
  for (const agent of ["Googlebot", "Bingbot", "OAI-SearchBot"]) {
    assert.equal(allowed(robots.content, agent, "/"), true, agent);
    assert.equal(allowed(robots.content, agent, "/admin/x"), false, agent);
  }
  assert.equal(allowed(robots.content, "GPTBot", "/"), false);
  assert.equal(allowed(robots.content, "CCBot", "/"), false);
});

test("a full audit keeps the live robots.txt, so the kit rewrites it instead of guessing", async () => {
  const corpus = await startCorpus(SITES);
  try {
    const report = await corpusEngine().auditUrl(`${corpus.origins["ai-bots-blocked"]}/`, {
      maxPages: 1,
      skipCompetitors: true
    });
    assert.match(report.robotsTxt.body, /User-agent: PerplexityBot\nDisallow: \//);
    const robots = buildFixKitFiles(report).find((file) => file.path === "robots.txt");
    const robotsUrl = `${corpus.origins["ai-bots-blocked"]}/robots.txt`;
    const can = (agent) =>
      robotsParser(robotsUrl, robots.content).isAllowed(`${corpus.origins["ai-bots-blocked"]}/`, agent);
    assert.equal(can("PerplexityBot"), true);
    assert.equal(can("GPTBot"), false);
    assert.equal(can("ClaudeBot"), false);
    assert.match(robots.content, /^Content-Signal: search=yes, ai-train=no$/m);
  } finally {
    corpus.close();
  }
});
