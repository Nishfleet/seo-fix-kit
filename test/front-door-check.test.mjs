/** @file The front-door checks ask again through a fresh deploy's 522s, and accept a sitemap on the host they were sent to. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkCanonical, checkCrawlFiles, retrying } from "../server/front-door-check.mjs";

const answer = (body, status = 200) => new Response(body, { status, headers: { "x-front-door": "pages" } });

test("a 522 or a dropped connection is asked again, and a 404 is not", async () => {
  const replies = [() => answer("", 522), () => Promise.reject(new Error("reset")), () => answer("ok")];
  let calls = 0;
  const fetcher = retrying(async () => replies[calls++](), 1);
  assert.equal(await (await fetcher("https://x.test/")).text(), "ok");
  assert.equal(calls, 3);
  let missing = 0;
  const notFound = retrying(async () => (missing++, answer("", 404)), 1);
  assert.equal((await notFound("https://x.test/")).status, 404);
  assert.equal(missing, 1);
  const down = retrying(async () => answer("", 503), 1);
  assert.equal((await down("https://x.test/")).status, 503);
});

const crawlFiles = (loc) => async (url) =>
  String(url).endsWith("/robots.txt")
    ? answer("User-agent: *\nSitemap: /sitemap.xml")
    : answer(`<urlset><url><loc>${loc}/</loc></url></urlset>`);

test("the sitemap may list the canonical host or the host being checked, and nothing else", async () => {
  const base = "https://seo-fix-kit-edge.pages.dev";
  assert.match(await checkCrawlFiles({ base, fetcher: crawlFiles(base), pages: true }), /answer/);
  assert.match(await checkCrawlFiles({ base, fetcher: crawlFiles("https://seofixkit.com"), pages: true }), /answer/);
  await assert.rejects(checkCrawlFiles({ base, fetcher: crawlFiles("https://elsewhere.example"), pages: true }));
});

const pagesWithCanonical = (origin) => async (url) =>
  answer(`<link rel="canonical" href="${origin}${new URL(String(url)).pathname}">`);

test("canonical tags may name the canonical host or the host being checked, and nothing else", async () => {
  const base = "https://seo-fix-kit-edge.pages.dev";
  for (const origin of [base, "https://seofixkit.com"])
    assert.match(await checkCanonical({ base, fetcher: pagesWithCanonical(origin), pages: true }), /canonicals/);
  await assert.rejects(
    checkCanonical({ base, fetcher: pagesWithCanonical("https://elsewhere.example"), pages: true }),
    /canonical is https:\/\/elsewhere/
  );
  await assert.rejects(
    checkCanonical({ base: "https://seofixkit.com", fetcher: pagesWithCanonical(base), pages: true }),
    /canonical is/
  );
});
