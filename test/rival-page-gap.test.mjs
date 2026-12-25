import assert from "node:assert/strict";
import test from "node:test";
import { matchingPage, pageLinkAssets, rivalPageGap } from "../shared/page-link-assets.js";
import { rivalPageGapFor } from "../worker/lib/link-outreach.js";

const RIVAL = `<html><body><nav><a href="/pricing">Pricing</a></nav><main>
<h1>Freelance rates survey 2026</h1>
<p>We surveyed 1,200 freelancers in March. The median rate was $85 an hour, up 6% on last year.</p>
<p>Designers charged 18% less than developers, and 41% raised prices at least once.</p>
<p>Writers billed 3.5 projects a month on average across the whole sample.</p>
<table><tr><td>Role</td><td>Rate</td></tr></table>
<a href="/files/rates-2026.xlsx">Download the data</a>
<img src="/chart.png" alt="chart"><img src="/chart2.png" alt="chart">
<p>Sources: <a href="https://bls.gov/x">BLS</a>, <a href="https://upwork.com/y">Upwork</a>.</p>
</main><footer><p>Copyright 2026, 12 offices worldwide, all rights reserved.</p></footer></body></html>`;

const OURS = `<html><body><main><h1>Freelance rates</h1>
<p>Setting your rate depends on your skills and the market you work in every single day.</p>
<p>Our median client pays 20% more for urgent work, and 3 in 10 ask for a discount.</p>
<p>Check what peers charge before you send a quote to anyone at all.</p>
<p>Updated March 2026.</p></main></body></html>`;

test("a page's link assets count its study, downloads, tables, figures and sources, not its nav or footer", () => {
  const assets = pageLinkAssets(RIVAL, "https://rival.com/freelance-rates-survey");
  assert.equal(assets.study, 1);
  assert.equal(assets.download, 1);
  assert.equal(assets.tables, 1);
  assert.equal(assets.figures, 4);
  assert.equal(assets.images, 2);
  assert.equal(assets.sources, 2);
  assert.equal(assets.updated, 0);
});

test("exactly two things our page lacks, most quotable first, with the rival URL as proof", () => {
  const rival = {
    url: "https://rival.com/freelance-rates-survey",
    assets: pageLinkAssets(RIVAL, "https://rival.com/x")
  };
  const ours = { url: "https://site.com/freelance-rates", assets: pageLinkAssets(OURS, "https://site.com/x") };
  const gap = rivalPageGap(rival, ours);
  assert.equal(gap.ourPage, "https://site.com/freelance-rates");
  assert.deepEqual(
    gap.missing.map((row) => [row.key, row.rival, row.ours, row.proof]),
    [
      ["study", "its own study or data, with how it was gathered", "none", rival.url],
      ["download", "a template or file to download", "none", rival.url]
    ]
  );
  const none = rivalPageGap(rival, null);
  assert.equal(none.ourPage, "");
  assert.deepEqual(
    none.missing.map((row) => row.key),
    ["study", "download", "tables"],
    "with no page of ours, the three things a new page needs"
  );
});

test("our matching page shares the rival page's subject words", () => {
  const pages = [
    { url: "https://site.com/", title: "Site home" },
    { url: "https://site.com/freelance-rates", title: "Freelance rates calculator" }
  ];
  assert.equal(
    matchingPage("Freelance rates survey 2026 https://rival.com/freelance-rates-survey", pages),
    pages[1].url
  );
  assert.equal(matchingPage("Kitchen remodel costs", pages), "");
});

test("the comparison reads the rival page and our matching page, and refuses our own site as the rival", async () => {
  const fetcher = async (url) => {
    const href = String(url);
    if (href.endsWith("/robots.txt")) return new Response("", { status: 404 });
    const html = href.startsWith("https://rival.com/")
      ? RIVAL
      : href === "https://site.com/freelance-rates"
        ? OURS
        : "";
    return html
      ? new Response(html, { headers: { "content-type": "text/html" } })
      : new Response("", { status: 404, headers: { "content-type": "text/html" } });
  };
  const report = {
    url: "https://site.com/",
    pages: [{ url: "https://site.com/freelance-rates", title: "Freelance rates" }]
  };
  const options = { fetcher, privateAddressResolver: () => false };
  const gap = await rivalPageGapFor(
    report,
    { rivalUrl: "https://rival.com/freelance-rates-survey", rivalTitle: "Freelance rates survey 2026" },
    options
  );
  assert.equal(gap.ourPage, "https://site.com/freelance-rates");
  assert.equal(gap.missing.length, 2);
  await assert.rejects(rivalPageGapFor(report, { rivalUrl: "https://site.com/other" }, options), /rival page's URL/);
});
