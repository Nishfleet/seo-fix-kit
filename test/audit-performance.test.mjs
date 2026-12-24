import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  collectPerformanceInsights,
  collectTopPagePerformance,
  fetchPageSpeedInsights
} from "../shared/audit/performance.js";

const home = { url: "https://example.com/", rendered: { loadDurationMs: 900 }, transferSize: 2048 };

describe("PageSpeed collection", () => {
  test("the home page block says why it fell back to rendered-browser numbers", async () => {
    const skipped = await collectPerformanceInsights(home, Promise.resolve(null));
    const failed = await collectPerformanceInsights(home, Promise.resolve({ error: new Error("quota") }));
    const ok = await collectPerformanceInsights(
      home,
      Promise.resolve({ raw: { lighthouseResult: { categories: { performance: { score: 0.9 } } } } })
    );
    assert.deepEqual(
      [skipped, failed, ok].map((block) => [block.status, block.source]),
      [
        ["skipped", "rendered-lab"],
        ["unavailable", "rendered-lab"],
        ["success", "pagespeed-insights-v5"]
      ]
    );
    assert.equal(failed.reason, "quota");
    assert.equal(ok.performanceScore, 90);
  });

  test("top pages are the best-linked indexable page of each section, and the home page is left out", async () => {
    const asked = [];
    const page = (path, linkScore, indexable = true) => ({
      url: `https://example.com${path}`,
      linkScore,
      indexability: { indexable }
    });
    const pages = [
      page("/", 99),
      page("/blog/a", 5),
      page("/blog/b", 9),
      page("/shop/x", 3),
      page("/hidden/y", 50, false)
    ];
    const results = await collectTopPagePerformance("https://example.com/", pages, {}, async (url) => {
      asked.push(url);
      return {};
    });
    assert.deepEqual(asked, ["https://example.com/blog/b", "https://example.com/shop/x"]);
    assert.deepEqual([...results.keys()], asked);
  });

  test("a request the API rejects with the agentic category is sent again without it", async () => {
    const sent = [];
    const fetchImpl = async (href) => {
      const url = new URL(href);
      sent.push(url.searchParams.getAll("category"));
      return url.searchParams.getAll("category").length > 1
        ? new Response("{}", { status: 400 })
        : Response.json({ id: "ok" });
    };
    const raw = await fetchPageSpeedInsights(fetchImpl, "https://example.com/", { pageSpeedSleep: async () => {} });
    assert.deepEqual(raw, { id: "ok" });
    assert.deepEqual(sent, [["performance", "AGENTIC_BROWSING"], ["performance"]]);
  });
});
