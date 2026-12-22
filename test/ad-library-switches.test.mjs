import assert from "node:assert/strict";
import test from "node:test";
import { helpArticleHtml, helpInstallLinks } from "../worker/routes/help.js";
import { integrationStatus } from "../worker/routes/status.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");

test("help and the status page name Meta and TikTok ads only when their ad library source is set up", async () => {
  const off = helpArticleHtml("https://seofixkit.com", "competitor-ads", helpInstallLinks({}));
  assert.doesNotMatch(off, /Facebook and Instagram ads/);
  assert.doesNotMatch(off, /TikTok&#39;s ad library|TikTok's ad library/);
  assert.doesNotMatch(off, /ad library call costs/);
  assert.match(off, /Ads Transparency Center/);

  const metaOnly = { META_AD_LIBRARY_ENABLED: "true", META_AD_LIBRARY_TOKEN: "token" };
  const meta = helpArticleHtml("https://seofixkit.com", "competitor-ads", helpInstallLinks(metaOnly));
  assert.match(meta, /Facebook and Instagram ads/);
  assert.doesNotMatch(meta, /competitor&#39;s TikTok ads|competitor's TikTok ads/);
  assert.match(meta, /ad library call costs/);

  const both = { SCRAPECREATORS_API_KEY: "key" };
  const page = helpArticleHtml("https://seofixkit.com", "competitor-ads", helpInstallLinks(both));
  assert.match(page, /Facebook and Instagram ads/);
  assert.match(page, /TikTok ads/);
  assert.doesNotMatch(JSON.stringify(helpInstallLinks(both)), /key"/);

  const db = createTestD1();
  const keys = async (env) => (await integrationStatus({ WAITLIST_DB: db, ...env }, NOW)).map((item) => item.key);
  assert.deepEqual(
    (await keys({})).filter((key) => key.endsWith("-ads")),
    []
  );
  assert.deepEqual(
    (await keys(metaOnly)).filter((key) => key.endsWith("-ads")),
    ["meta-ads"]
  );
  assert.deepEqual(
    (await keys(both)).filter((key) => key.endsWith("-ads")),
    ["meta-ads", "tiktok-ads"]
  );
});
