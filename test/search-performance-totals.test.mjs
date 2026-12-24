import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildSearchPerformance } from "../shared/search-data.js";
import { labelPlatformLimits } from "../shared/platform-limits.js";

const row = (url, clicks) => ({ keys: [url], clicks, impressions: clicks * 10, position: 4 });

describe("search performance and platform limits", () => {
  test("previous clicks are summed when the earlier period is compared, and left unknown when it is not", () => {
    const input = {
      host: "example.com",
      gscPages: [row("https://example.com/a", 5)],
      gscPagesPrevious: [row("https://example.com/a", 3)]
    };
    const compared = buildSearchPerformance(input);
    const alone = buildSearchPerformance({ ...input, comparison: false });
    assert.equal(compared.totals.previousClicks, 3);
    assert.equal(compared.pages[0].previousClicks, 3);
    assert.equal(alone.totals.previousClicks, null);
    assert.equal(alone.pages[0].previousClicks, null);
    assert.equal(alone.totals.clicks, 5);
  });

  test("on a Shopify store, header findings are marked out of the owner's hands and sorted to the end of the plan", () => {
    const report = labelPlatformLimits({
      pages: [{ url: "https://shop.example/", rendered: { scripts: ["https://cdn.shopify.com/s/app.js"] } }],
      findings: [
        { title: "No Content-Security-Policy", severity: "warning" },
        { title: "Missing title", severity: "warning" }
      ],
      repairPlan: [
        { title: "No Content-Security-Policy", priority: 1 },
        { title: "Missing title", priority: 2 }
      ]
    });
    assert.equal(report?.hostedPlatform?.id, "shopify");
    assert.deepEqual(
      report?.repairPlan?.map((item) => [item.title, item.priority, Boolean(item.platformLimit)]),
      [
        ["Missing title", 1, false],
        ["No Content-Security-Policy", 2, true]
      ]
    );
  });
});
