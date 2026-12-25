import assert from "node:assert/strict";
import test from "node:test";
import { anchorGroup, anchorMix, buildBacklinkAudit } from "../shared/backlink-audit.js";

test("anchor text falls into brand, URL, target keyword or other", () => {
  const keywords = ["emergency plumber austin"];
  assert.equal(anchorGroup("Acme Plumbing", "acmeplumbing.com", keywords), "brand");
  assert.equal(anchorGroup("https://acmeplumbing.com/", "acmeplumbing.com", keywords), "url");
  assert.equal(anchorGroup("acmeplumbing.com", "acmeplumbing.com", keywords), "url");
  assert.equal(anchorGroup("Emergency plumber Austin", "acmeplumbing.com", keywords), "exact");
  assert.equal(anchorGroup("best emergency plumber austin tx", "acmeplumbing.com", keywords), "exact");
  assert.equal(
    anchorGroup("a guide on what an emergency plumber austin call costs in winter", "acmeplumbing.com", keywords),
    "other"
  );
  assert.equal(anchorGroup("this guide", "acmeplumbing.com", keywords), "other");
});

test("the mix counts live links only and lists the keyword anchors", () => {
  const live = (anchor, sourceUrl = `https://${anchor.length}.example/p`) => ({
    live: true,
    sourceUrl,
    discoveredAnchorText: anchor
  });
  const mix = anchorMix(
    [
      live("Acme Plumbing"),
      live("emergency plumber austin", "https://a.example/p"),
      live("this guide"),
      live("acmeplumbing.com"),
      { live: false, sourceUrl: "https://gone.example/p", anchorText: "emergency plumber austin" }
    ],
    "acmeplumbing.com",
    ["Emergency Plumber Austin"]
  );
  assert.equal(mix.total, 4);
  assert.deepEqual(mix.counts, { brand: 1, url: 1, exact: 1, other: 1 });
  assert.deepEqual(mix.shares, { brand: 25, url: 25, exact: 25, other: 25 });
  assert.deepEqual(mix.exactLinks, [{ sourceUrl: "https://a.example/p", anchor: "emergency plumber austin" }]);
  assert.equal(mix.keywordsKnown, true);
});

test("an audit where a third or more of live links use a target keyword warns and names the links", async () => {
  const anchors = ["water heater repair", "water heater repair", "Water heater repair", "Acme Plumbing", "read more"];
  const pages = Object.fromEntries(
    anchors.map((anchor, index) => [
      `https://site${index}.example/p`,
      `<p>See <a href="https://acmeplumbing.com/water-heaters" rel="${index === 4 ? "ugc" : ""}">${anchor}</a></p>`
    ])
  );
  const fetcher = async (url, init) =>
    init?.method === "HEAD"
      ? new Response(null, { status: 200 })
      : new Response(pages[url] || "", { status: pages[url] ? 200 : 404, headers: { "content-type": "text/html" } });
  const audit = await buildBacklinkAudit(
    { url: "https://acmeplumbing.com/", pages: [] },
    Object.keys(pages).map((sourceUrl) => ({ sourceUrl, targetUrl: "https://acmeplumbing.com/water-heaters" })),
    { fetcher, privateAddressResolver: () => false, keywords: ["water heater repair"] }
  );
  assert.deepEqual(audit.anchorMix.counts, { brand: 1, url: 0, exact: 3, other: 1 });
  assert.equal(audit.summary.ugc, 1);
  const warning = audit.repairOpportunities.find((item) => /target keywords as the link text/.test(item.title));
  assert.ok(warning, "keyword-heavy anchors are flagged");
  assert.match(warning.title, /^60% of your live backlinks/);
  assert.match(warning.proof, /brand 20%, URL 0%, keyword 60%, other 20%/);
  assert.match(warning.proof, /"water heater repair" on https:\/\/site0\.example\/p/);
  assert.match(warning.fix, /brand name or the page's title/);
});

test("an audit with no keywords never calls an anchor a target keyword", async () => {
  const fetcher = async (url, init) =>
    init?.method === "HEAD"
      ? new Response(null, { status: 200 })
      : new Response('<a href="https://acmeplumbing.com/">water heater repair</a>', {
          headers: { "content-type": "text/html" }
        });
  const audit = await buildBacklinkAudit(
    { url: "https://acmeplumbing.com/", pages: [] },
    ["https://a.example/p", "https://b.example/p", "https://c.example/p"].map((sourceUrl) => ({
      sourceUrl,
      targetUrl: "https://acmeplumbing.com/"
    })),
    { fetcher, privateAddressResolver: () => false }
  );
  assert.equal(audit.anchorMix.counts.exact, 0);
  assert.equal(audit.anchorMix.keywordsKnown, false);
  assert.ok(!audit.repairOpportunities.some((item) => /target keywords as the link text/.test(item.title)));
});
