import { expect, test } from "./fixtures.mjs";

const PAGES = [
  { path: "/demo", shows: ".demo-focal .demo-focal-figure", count: [".demo-band-list > li", 6] },
  { path: "/support", shows: ".support-top .support-mail", count: [".support-links > li", 4] },
  { path: "/vs", shows: ".compare-blocks .compare-block-head", hidden: ".growth-section[hidden]" },
  { path: "/vs/screaming-frog", shows: ".vs-strengths .vs-ours", count: [".vs-strengths > div", 2] },
  { path: "/vs/search-atlas-otto", shows: ".vs-strengths .vs-ours", count: [".vs-strengths > div", 2] },
  { path: "/vs/alli-ai", shows: ".vs-strengths .vs-ours", count: [".vs-strengths > div", 2] },
  { path: "/vs/peec-ai", shows: ".vs-strengths .vs-ours", count: [".vs-strengths > div", 2] },
  { path: "/vs/otterly-ai", shows: ".vs-strengths .vs-ours", count: [".vs-strengths > div", 2] },
  { path: "/privacy", shows: ".legal-body > .legal-subhead", count: [".legal-toc a", 8] },
  { path: "/terms", shows: ".legal-body > .byline" },
  { path: "/dpa", shows: ".legal-body > .eyebrow" },
  { path: "/status", shows: ".status-head time" },
  { path: "/changelog", shows: ".changelog-week .week-top", hidden: ".changelog-week details.fold:not([open]) h3" },
  { path: "/about", shows: ".about-proof .client-figure" },
  { path: "/methodology", shows: ".check-groups", count: [".loop-map", 3] },
  { path: "/blog", shows: ".post-row > time:first-child" },
  { path: "/docs/webhooks", shows: ".event-grid code", hidden: "details.event-notes:not([open]) p" }
];

test.describe("pages the server finishes in the new look", () => {
  test.use({ allowFailedRequests: true });

  test("show their full layout at once with the preview script blocked", async ({ page }) => {
    await page.route("**/new-look-site.js", (route) => route.abort());
    for (const { path, shows, count, hidden } of PAGES) {
      await page.goto(`${path}?look=new`);
      await expect(page.locator("html"), path).toHaveAttribute("data-look-final", "");
      await expect(page.locator("html"), path).not.toHaveClass(/nl-ready/);
      await expect(page.locator(`main ${shows}`).first(), path).toBeVisible();
      if (count) await expect(page.locator(`main ${count[0]}`), path).toHaveCount(count[1]);
      if (hidden) await expect(page.locator(`main ${hidden}`).first(), path).toBeHidden();
      const waiting = await page
        .locator("main > :not(.hero)")
        .evaluateAll((nodes) => nodes.filter((node) => getComputedStyle(node).visibility === "hidden").length);
      expect(waiting, path).toBe(0);
    }
  });

  test("keep the support closer, status time and legal contents in step with the page", async ({ page }) => {
    await page.route("**/new-look-site.js", (route) => route.abort());
    await page.goto("/support?look=new");
    await expect(page.getByRole("heading", { name: "Still need a hand?" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Billing Change plan, card or invoices" })).toHaveAttribute(
      "href",
      "/docs/billing"
    );
    await page.goto("/status");
    await expect(page.locator("main .status-head time")).toHaveText(
      /^Checked \d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d UTC$/
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/privacy");
    const contents = page.getByRole("navigation", { name: "On this page" });
    await contents.getByRole("link", { name: "Cookies and browser storage" }).click();
    await expect(page).toHaveURL(/#section-2$/);
    await expect(page.getByRole("heading", { name: "Cookies and browser storage" })).toBeInViewport();
  });

  test("still copy help code once the preview script runs", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/docs/webhooks?look=new");
    await expect(page.locator("html")).toHaveClass(/nl-ready/);
    const copy = page.locator("main .code-wrap .code-copy");
    await expect(copy).toHaveCount(1);
    await copy.click();
    await expect(copy).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("createHmac");
  });

  test("are sent as before without the preview @old-look", async ({ page }) => {
    await page.goto("/vs?look=old");
    await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
    await expect(page.locator("main table.view-compare")).toBeVisible();
    await expect(page.locator("main .compare-blocks")).toHaveCount(0);
  });
});
