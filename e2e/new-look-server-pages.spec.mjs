import { expect, test } from "./fixtures.mjs";

const noPreviewScript = async (page, path) => {
  await page.route("**/new-look-site.js", (route) => route.abort());
  await page.goto(`${path}?look=new`);
  await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
  await expect(page.locator("html")).not.toHaveClass(/nl-ready/);
};

const shownAtOnce = (locator) =>
  locator.evaluate((element) => ({
    visibility: getComputedStyle(element).visibility,
    waiting: element.getAnimations().some((animation) => animation.animationName === "nl-show")
  }));

test.describe("preview pages the server sends in their final shape", () => {
  test.use({ allowFailedRequests: true });

  test("pricing shows grouped rows, priced headings and the case figure without the preview script", async ({
    page
  }) => {
    await noPreviewScript(page, "/pricing");
    const table = page.locator("main table.compare[data-grouped]");
    await expect(table.locator("tbody.compare-group").first().locator("th[scope=colgroup]")).toHaveText(
      "Audits and reports"
    );
    await expect(table.locator("tbody:not(.compare-group)")).toHaveCount(0);
    await expect(table.locator("thead th").nth(2).locator("span")).toHaveText(/ once$/);
    await expect(page.locator("main .compare-picker button")).toHaveText(["Free audit", "Fix Pack"]);
    await expect(page.locator("main .compare-picker button[aria-pressed=true]")).toHaveText("Free audit");
    await expect(page.locator("main .case-band .case-figure")).toHaveText("85→100");
    await expect(page.locator("main .plans .btn-primary")).toHaveCount(1);
    expect(await shownAtOnce(table)).toEqual({ visibility: "visible", waiting: false });
  });

  test("on a phone, pricing without the preview script shows every plan and no plan picker", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await noPreviewScript(page, "/pricing");
    const table = page.locator("main table.compare");
    const plans = await page.locator("main .plans .plan").count();
    await expect(page.locator("main .compare-picker")).toBeHidden();
    await expect(table.locator("thead th:visible")).toHaveCount(plans + 1);
    for (const cell of await table.locator("tbody tr:nth-child(2) td").all()) await expect(cell).toBeVisible();
  });

  test("on a phone, the plan picker shows one plan at a time once the preview script wires it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing?look=new");
    const picker = page.getByRole("group", { name: "Show one plan" });
    await expect(picker).toBeVisible();
    const table = page.locator("main table.compare");
    await expect(table.locator("thead th:visible")).toHaveCount(2);
    await picker.getByRole("button", { name: "Fix Pack" }).click();
    await expect(picker.getByRole("button", { name: "Fix Pack" })).toHaveAttribute("aria-pressed", "true");
    await expect(table.locator("thead th:visible").nth(1)).toContainText("Fix Pack");
  });

  test("the tools index shows the page check form and rows of tools without the preview script", async ({ page }) => {
    await noPreviewScript(page, "/tools");
    await expect(page.locator("main form.tools-check")).toHaveAttribute("action", "/check");
    await expect(page.getByLabel("Free page check: see a page the way a browser does")).toBeVisible();
    await expect(page.locator("main .list-filter")).toBeHidden();
    await expect(page.locator("main .tools-start, main .tool-grid, main a.card")).toHaveCount(0);
    const rows = page.locator("main .tools-category[data-filter-group] .row-list > li[data-filter-item]");
    expect(await rows.count()).toBeGreaterThan(20);
    await expect(rows.first().locator("a > strong")).not.toBeEmpty();
    expect(await shownAtOnce(page.locator("main .tools-category").first())).toEqual({
      visibility: "visible",
      waiting: false
    });
  });

  test("the integrations index shows every group as rows without the preview script", async ({ page }) => {
    await noPreviewScript(page, "/integrations");
    await expect(page.locator("main .list-filter")).toBeHidden();
    await expect(page.locator("main .group-chips")).toBeHidden();
    const sections = page.locator("main .growth-section[data-filter-group]");
    expect(await sections.count()).toBeGreaterThan(1);
    for (const section of await sections.all()) await expect(section).toBeVisible();
    await expect(page.locator("main .growth-grid")).toHaveCount(0);
    await expect(page.locator("main .row-list em").first()).toHaveText(/soon/i);
    await expect(page.locator("main .hero .hero-actions .btn")).toHaveCount(2);
    await expect(page.locator("#site-nav .nav-cta")).toHaveCount(1);
  });

  test("an integration page lists the rest of its group as rows without the preview script", async ({ page }) => {
    await noPreviewScript(page, "/integrations/github");
    const more = page.locator("main .growth-section").filter({ has: page.getByRole("heading", { name: /^More / }) });
    await expect(more.locator(".row-list > li a[href$='/integrations/wordpress'] strong")).toHaveText("WordPress");
    await expect(more.locator(".growth-grid")).toHaveCount(0);
    await expect(page.locator("main h1")).toHaveText("SEO\u00a0Fix\u00a0Kit + GitHub");
    await expect(page.locator("main .hero .hero-actions")).toBeVisible();
  });

  test("the tool and integration search boxes and group chips appear once the preview script wires them", async ({
    page
  }) => {
    await page.goto("/tools?look=new");
    await expect(page.getByRole("searchbox", { name: "Find a tool" })).toBeVisible();
    await page.goto("/integrations?look=new");
    await expect(page.getByRole("searchbox", { name: "Find a tool you use" })).toBeVisible();
    const chips = page.getByRole("group", { name: "Show a group" }).getByRole("button");
    await expect(chips.first()).toHaveText("All");
    await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
    await expect(chips).toHaveCount((await page.locator("main .growth-section[data-filter-group]").count()) + 1);
  });
});
