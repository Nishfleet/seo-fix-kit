import test from "node:test";
import assert from "node:assert/strict";
import { contentUsageOf, regionalCrawlersFor, robotsAccess } from "../shared/robots-access.js";
import { adsBotAccess } from "../shared/paid-ads.js";

const robots = (body) => ({ ok: true, status: 200, url: "https://shop.example/robots.txt", body });

test("robots.txt blocks on Googlebot-Image, Storebot-Google and OAI-AdsBot are reported", () => {
  const access = robotsAccess(
    robots(
      "User-agent: *\nAllow: /\n\nUser-agent: Googlebot-Image\nDisallow: /\n\nUser-agent: Storebot-Google\nDisallow: /"
    ),
    "https://shop.example/"
  );
  assert.deepEqual(
    access.blockedGoogleProducts.map((bot) => bot.agent),
    ["Googlebot-Image", "Storebot-Google"]
  );
  const allBlocked = robotsAccess(robots("User-agent: *\nDisallow: /"), "https://shop.example/");
  assert.deepEqual(allBlocked.blockedGoogleProducts, []);
  const ads = adsBotAccess(robots("User-agent: OAI-AdsBot\nDisallow: /"), ["https://shop.example/landing"]);
  assert.equal(ads.openai.length, 1);
  assert.equal(ads.openaiNamed, true);
});

test("Content-Usage train-ai=n is read from robots.txt and headers", () => {
  assert.equal(contentUsageOf(robots("User-agent: *\nContent-Usage: train-ai=n\nAllow: /")).noTraining, true);
  assert.equal(contentUsageOf(robots("User-agent: *\nAllow: /"), { "Content-Usage": "train-ai=n" }).noTraining, true);
  assert.equal(contentUsageOf(robots("User-agent: *\nAllow: /")).declared, false);
});

test("regional search crawlers are checked for the site's audience only", () => {
  assert.deepEqual(
    regionalCrawlersFor("en-GB").map((bot) => bot.agent),
    ["Applebot", "Slurp"]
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
