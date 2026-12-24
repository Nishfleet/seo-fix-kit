import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { clientRedirectKind, createSiteCrawler, failedPageReason } from "../shared/audit/crawl-site.js";

describe("site crawler", () => {
  test("a client-side redirect is named by how the page moved", () => {
    const requested = "https://example.com/old";
    const kinds = [
      { static: { metaRefresh: "0;url=/new" } },
      { headers: { Refresh: "0;url=/new" } },
      { rendered: { finalUrl: "https://example.com/new", documentLoads: 2 } },
      { rendered: { finalUrl: "https://example.com/old", documentLoads: 1 } },
      { static: { title: "Old" }, rendered: { finalUrl: "https://example.com/new", title: "New" } }
    ].map((page) => clientRedirectKind(page, requested));
    assert.deepEqual(kinds, ["meta refresh", "Refresh header", "JavaScript", "", "JavaScript"]);
  });

  test("a failed page reason hides browser internals and keeps a plain error short and unpunctuated", () => {
    const gone = failedPageReason({ code: "BROWSER_GONE", message: "Target closed" });
    const slow = failedPageReason(new Error("Navigation timeout of 30000 ms exceeded"));
    assert.ok(!gone.includes("Target closed"));
    assert.ok(!slow.includes("30000"));
    assert.notEqual(gone, slow);
    assert.equal(failedPageReason(new Error("Connection   refused.")), "Connection refused");
    assert.equal(failedPageReason(new Error("x".repeat(400))).length, 160);
    assert.ok(failedPageReason(null).length > 0);
  });

  test("a browser that will not start fails the render session before any page is asked for", async () => {
    const crawler = createSiteCrawler({
      launchBrowser: async () => {
        throw new Error("no chromium");
      },
      fetchText: async () => ({}),
      canonicalNoindex: async () => false,
      clock: () => 0,
      axeFor: () => null,
      axeRuns: new Map()
    });
    await assert.rejects(crawler.openRenderSession({ tabs: 2 }));
  });
});
