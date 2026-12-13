import assert from "node:assert/strict";
import test from "node:test";

import { buildFixKitFiles } from "../shared/fix-kit-files.js";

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
