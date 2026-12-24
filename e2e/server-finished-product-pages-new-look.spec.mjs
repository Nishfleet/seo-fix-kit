import { expect, test } from "./fixtures.mjs";

const PAGES = [
  { path: "/small-business-seo-audit", shows: ".check-example td.verdict-bad", count: [".hero .hero-actions .btn", 2] },
  {
    path: "/rendered-vs-static-seo-audit",
    shows: ".split-view .split-real",
    hidden: '[aria-label^="Raw HTML scanner"]'
  },
  { path: "/ai-answer-readiness", shows: ".check-example h2", hidden: "details.fold:not([open]) > section.band h2" },
  { path: "/shopify-seo-audit", shows: ".store-chart .store-squares", count: [".store-chart li", 8] },
  { path: "/agencies", shows: ".client-report .client-figure", count: [".client-fixes > li", 3] },
  { path: "/proof", shows: ".score-steps .step-change", hidden: "details.fold:not([open]) .receipt" },
  { path: "/check", shows: ".check-example table", hidden: "#url-field-error" },
  { path: "/security", shows: "h1", count: ["main.nl-prose", 1] },
  { path: "/accessibility", shows: "h1", count: ["main.nl-prose", 1] },
  { path: "/press", shows: ".brand-previews img", count: [".brand-previews li", 6] },
  { path: "/ai-prompts", shows: ".prompt-list .prompt-copy" },
  { path: "/roadmap", shows: ".roadmap-column .roadmap-item", hidden: ".roadmap-item[data-fold]" },
  { path: "/blog/soft-404-errors", shows: ".post-end .post-back a" },
  { path: "/templates/technical-seo-checklist", shows: ".csv-table th", hidden: "pre.growth-preview" },
  { path: "/issues/llms-txt", shows: ".hero .hero-crumb a" },
  { path: "/docs", shows: ".help-category h2" },
  { path: "/issues", shows: "h1" },
  { path: "/checks", shows: "p.dot-links" },
  { path: "/seo-myths", shows: "h1" },
  { path: "/glossary", shows: "h1" },
  { path: "/templates", shows: "h1" },
  { path: "/agent-skills", shows: "h1" },
  { path: "/wordpress-seo-audit", shows: "h1" },
  { path: "/webflow-seo-audit", shows: "h1" }
];

test.describe("landing and product pages the server finishes in the new look", () => {
  test.use({ allowFailedRequests: true });

  test("show their full layout at once with the preview script blocked", async ({ page }) => {
    test.setTimeout(90_000);
    await page.route("**/new-look-site.js", (route) => route.abort());
    for (const { path, shows, count, hidden } of PAGES) {
      await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=new`);
      await expect(page.locator("html"), path).toHaveAttribute("data-look-final", "");
      await expect(page.locator("html"), path).not.toHaveClass(/nl-ready/);
      await expect(page.locator(`main ${shows}`).first(), path).toBeVisible();
      if (count)
        await expect(page.locator(count[0].startsWith("main") ? count[0] : `main ${count[0]}`), path).toHaveCount(
          count[1]
        );
      if (hidden) await expect(page.locator(`main ${hidden}`).first(), path).toBeHidden();
      await expect(page.locator("#site-nav .nav-cta"), path).toHaveText("Check a page");
      const waiting = await page
        .locator("main > :not(.hero, .list-filter)")
        .evaluateAll((nodes) => nodes.filter((node) => getComputedStyle(node).visibility === "hidden").length);
      expect(waiting, path).toBe(0);
    }
  });

  test("keep the menu link to the free check on a page the script still reshapes", async ({ page }) => {
    await page.route("**/new-look-site.js", (route) => route.abort());
    await page.goto("/account/email-change?look=new");
    await expect(page.locator("#site-nav .nav-cta")).toHaveAttribute("href", /\/check$/);
    await expect(page.locator("html")).not.toHaveAttribute("data-look-final", "");
  });

  test("still check the address, show every roadmap item and copy a prompt once the script runs", async ({
    page,
    context
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/check?look=new");
    await expect(page.locator("html")).toHaveClass(/nl-ready/);
    await page.locator("#check-button").click();
    await expect(page.locator("#url-field-error")).toHaveText(
      "Enter the address of a public page, like example.com/about."
    );
    await expect(page.locator("#url-input")).toHaveAttribute("aria-invalid", "true");
    await page.locator("#url-input").fill("example.com");
    await expect(page.locator("#url-field-error")).toBeHidden();

    await page.goto("/roadmap");
    const at = await page
      .locator("main .roadmap-column")
      .evaluateAll((columns) => columns.findIndex((column) => column.querySelector(".roadmap-more")));
    const column = page.locator("main .roadmap-column").nth(at);
    const total = await column.locator(".roadmap-item").count();
    await column.locator(".roadmap-more").click();
    await expect(column.locator(".roadmap-item:visible")).toHaveCount(total);
    await expect(column.locator(".roadmap-more")).toHaveCount(0);

    await page.goto("/ai-prompts");
    const copy = page.locator("main .prompt-copy").first();
    const label = (await copy.getAttribute("aria-label")).replace(/^Copy: /, "");
    await copy.click();
    await expect(copy).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(label);
  });
});
