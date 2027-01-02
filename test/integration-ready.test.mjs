import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { readyIntegrations } from "../worker/lib/integration-ready.js";
import { bingConfigured } from "../worker/lib/bing-webmaster.js";
import { providerAvailability } from "../worker/lib/fix-connections.js";
import { githubAppConfigured } from "../worker/lib/github-app.js";
import { adsAccountReady } from "../worker/lib/google-ads.js";
import { googleConfigured } from "../worker/lib/google.js";
import { microsoftAdsConfigured } from "../worker/lib/microsoft-ads.js";
import { mailProvidersOn } from "../worker/lib/outreach-mail.js";

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const PARTS = {
  GOOGLE_TOKEN_KEY: key(),
  FIX_APPLY_ENCRYPTION_KEY: key(),
  GOOGLE_OAUTH_CLIENT_ID: "id",
  GOOGLE_OAUTH_CLIENT_SECRET: "secret",
  GOOGLE_ADS_ENABLED: "true",
  MICROSOFT_ADS_CLIENT_ID: "id",
  MICROSOFT_ADS_CLIENT_SECRET: "secret",
  MICROSOFT_ADS_DEVELOPER_TOKEN: "token",
  GITHUB_APP_SLUG: "slug",
  GITHUB_APP_CLIENT_ID: "id",
  GITHUB_APP_CLIENT_SECRET: "secret",
  GITHUB_APP_PRIVATE_KEY: "pem",
  SHOPIFY_API_KEY: "key",
  SHOPIFY_API_SECRET: "secret",
  WEBFLOW_EU_CLIENT_ID: "id",
  WEBFLOW_EU_CLIENT_SECRET: "secret"
};
const NAMES = Object.keys(PARTS);

test("public integration readiness agrees with the checks each integration really runs", () => {
  for (let mask = 0; mask < 400; mask += 1) {
    const env = Object.fromEntries(
      NAMES.filter((_, index) => ((mask * 2654435761) >>> index) & 1).map((name) => [name, PARTS[name]])
    );
    const ready = readyIntegrations(env);
    const cms = providerAvailability(env);
    const mail = mailProvidersOn(env);
    const expected = {
      google: googleConfigured(env),
      "google-ads": adsAccountReady(env),
      "microsoft-ads": microsoftAdsConfigured(env),
      bing: bingConfigured(env),
      github: githubAppConfigured(env),
      wordpress: cms.wordpress,
      shopify: cms.shopify,
      webflow: cms.webflow,
      mail: mail.google || mail.microsoft
    };
    for (const [name, on] of Object.entries(expected)) {
      assert.equal(ready.has(name), Boolean(on), `${name} with ${Object.keys(env).join(", ") || "no keys"}`);
    }
  }
});

const page = async (path, env, cookie = "") => {
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, { headers: cookie ? { cookie } : {} }),
    env,
    {
      waitUntil() {},
      passThroughOnException() {}
    }
  );
  assert.equal(response.status, 200, path);
  return response.text();
};

test("integration pages sell an integration only while its production keys are set", async () => {
  const off = await page("/integrations/shopify", {});
  assert.match(off, /Switching on soon/);
  assert.doesNotMatch(off, /How to set up the Shopify integration/);
  assert.doesNotMatch(off, /Approve the requested store permissions/);
  assert.match(await page("/integrations/slack", {}), /How to set up the Slack integration/);

  const on = await page("/integrations/shopify", PARTS);
  assert.match(on, /How to set up the Shopify integration/);
  assert.doesNotMatch(on, /Switching on soon/);

  const count = (html) => Number(html.match(/content="(\d+) live SEO Fix Kit integrations/)?.[1]);
  const fewer = count(await page("/integrations", {}));
  const more = count(await page("/integrations", PARTS));
  assert.equal(more - fewer, 12, "the twelve keyed integrations count as live only with their keys");
  for (const cookie of ["", "sfk_look=new"]) {
    const index = (env) => page("/integrations", env, cookie);
    const off = await index({});
    const on = await index(PARTS);
    if (/<html data-look="new"/.test(off)) {
      const row = (html) => html.match(/<strong>Google Search Console<\/strong><span>[^<]*<\/span>(<em>[^<]*<\/em>)?/);
      assert.equal(row(off)?.[1], "<em>Coming soon</em>", cookie);
      assert.ok(row(on), cookie);
      assert.equal(row(on)[1], undefined, cookie);
    } else {
      assert.match(off, /<span class="growth-tag soon">Switching on soon<\/span><h3>Google Search Console<\/h3>/);
      assert.match(on, /<a class="card growth-card" href="[^"]*"><h3>Google Search Console<\/h3>/);
    }
  }
});

test("an integration that is not listed yet is tagged Coming soon, and one under review says so", async () => {
  for (const [slug, tag] of [
    ["google-docs", "Coming soon"],
    ["n8n", "Coming soon"],
    ["zapier", "In review"]
  ]) {
    const html = await page(`/integrations/${slug}`, {});
    assert.ok(html.includes(`· ${tag}`), slug);
    assert.doesNotMatch(html, /Awaiting publish/, slug);
  }
});
