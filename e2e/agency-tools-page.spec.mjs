import { expect, test } from "./fixtures.mjs";

const PATH = "/best-seo-tools-for-agencies";

for (const width of [320, 390, 1440]) {
  for (const look of ["old", "new"]) {
    test.describe(`the agency tools list at ${width}px in the ${look} look`, () => {
      test.use({ viewport: { width, height: 900 }, allowFailedRequests: true });

      test("fits the screen and shows the disclosure, every tool and the sources", async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
        await page.goto(`${PATH}?look=${look}`);
        await expect(page.getByRole("heading", { level: 1, name: "The best SEO tools for agencies" })).toBeVisible();
        await expect(page.locator("main .list-disclosure")).toContainText(
          "we make and sell SEO Fix Kit, one of the tools on this list, so we wrote it as an interested party"
        );
        await expect(page.locator("main .tool-pick")).toHaveCount(7);
        await expect(page.getByRole("heading", { level: 2, name: "How we chose" })).toBeVisible();
        await expect(page.locator("#sources time").first()).toHaveText("24 December 2026");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const wide = await page
          .locator("main .tool-pick, main .list-disclosure, main .tool-index")
          .evaluateAll((nodes) =>
            nodes.filter((node) => node.getBoundingClientRect().right > window.innerWidth + 0.5).map((node) => node.id)
          );
        expect(wide).toEqual([]);
      });
    });
  }
}

test.describe("the agency tools list", () => {
  test.use({ allowFailedRequests: true });

  test("jumps to a tool from the list at the top", async ({ page }) => {
    await page.goto(`${PATH}?look=new`);
    await page
      .getByRole("navigation", { name: "Tools on this list" })
      .getByRole("link", { name: "Search Atlas" })
      .click();
    await expect(page).toHaveURL(/#search-atlas$/);
    await expect(page.getByRole("heading", { level: 2, name: "Search Atlas" })).toBeInViewport();
  });
});

test.describe("the agencies page", () => {
  test.use({ allowFailedRequests: true });

  for (const look of ["old", "new"]) {
    test(`in the ${look} look tells teams what Agency Workspace covers and links the tools list`, async ({ page }) => {
      await page.goto(`/agencies?look=${look}`);
      const line = page.locator("main .agency-fit");
      await expect(line).toBeVisible();
      await expect(line).toContainText(
        "Agency Workspace covers up to 25 client sites and 10 team seats on one plan, with white-label client reports."
      );
      await line.getByRole("link", { name: "Compare it with other agency tools" }).click();
      await expect(page).toHaveURL(new RegExp(`${PATH}$`));
    });
  }
});

test.describe("the agency tools list in the new look", () => {
  test.use({ allowFailedRequests: true });

  test("on a phone the summary is a stack of cards with each tool's fit and price, linking its section", async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${PATH}?look=new`);
    const summary = page.locator("main .tool-summary");
    await expect(summary.getByRole("heading", { level: 2, name: "At a glance" })).toBeVisible();
    const rows = summary.locator("tbody tr");
    await expect(rows).toHaveCount(7);
    const shapes = await rows.evaluateAll((items) =>
      items.map((row) => {
        const box = row.getBoundingClientRect();
        const cells = [...row.children].map((cell) => cell.getBoundingClientRect());
        return {
          fits: box.left >= 0 && box.right <= window.innerWidth,
          stacked: cells.every((cell, index) => !index || cell.top >= cells[index - 1].bottom - 1)
        };
      })
    );
    expect(shapes.filter((shape) => !shape.fits || !shape.stacked)).toEqual([]);
    await expect(summary.locator("table")).toHaveJSProperty(
      "scrollWidth",
      await summary.locator("table").evaluate((node) => node.clientWidth)
    );
    await expect(rows.first().locator("td").last()).toContainText("pricing page");
    await rows.filter({ hasText: "Semrush" }).getByRole("link", { name: "Semrush" }).click();
    await expect(page).toHaveURL(/#semrush$/);
    await expect(page.getByRole("heading", { level: 2, name: "Semrush" })).toBeInViewport();
  });

  test("on a phone each tool keeps its facts in view and folds its long lists", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${PATH}?look=new`);
    const tool = page.locator("#ahrefs");
    await expect(tool.locator(".tool-facts")).toBeVisible();
    const list = tool.getByRole("heading", { level: 3, name: "Where Ahrefs beats SEO Fix Kit" });
    await expect(list).toBeHidden();
    await tool.locator(".tool-more > summary").click();
    await expect(list).toBeVisible();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height).toBeLessThan(11000);
  });

  test("on a wide screen each tool's lists show without opening anything", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${PATH}?look=new`);
    const tool = page.locator("#ahrefs");
    await expect(tool.locator(".tool-more > summary")).toBeHidden();
    await expect(tool.getByRole("heading", { level: 3, name: "Where Ahrefs beats SEO Fix Kit" })).toBeVisible();
    await expect(tool.getByRole("listitem").first()).toBeVisible();
    await expect(tool).toMatchAriaSnapshot(`
      - heading "Where Ahrefs beats SEO Fix Kit" [level=3]
      - list:
        - listitem: /Its own web index/
    `);
  });

  for (const width of [390, 1440]) {
    test(`at ${width}px the jump row stays under the header while the tools scroll by`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${PATH}?look=new`);
      const nav = page.getByRole("navigation", { name: "Tools on this list" });
      await expect(nav.getByRole("link").first()).toHaveText("At a glance");
      await nav.getByRole("link", { name: "Search Atlas" }).click();
      await expect(page).toHaveURL(/#search-atlas$/);
      const heading = page.getByRole("heading", { level: 2, name: "Search Atlas" });
      await expect(heading).toBeInViewport();
      const header = await page.locator(".site-header").boundingBox();
      const bar = await nav.boundingBox();
      expect(Math.abs(bar.y - (header.y + header.height))).toBeLessThan(2);
      expect((await heading.boundingBox()).y).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(bar.height).toBeLessThan(90);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await nav.getByRole("link", { name: "At a glance" }).click();
      await expect(page.locator("main .tool-summary h2")).toBeInViewport();
    });
  }

  test("which to pick reads as one line per buyer, each naming the tool to read about", async ({ page }) => {
    await page.goto(`${PATH}?look=new`);
    const picks = page.locator("main .pick-list > li");
    await expect(picks).toHaveCount(5);
    await expect(picks.first()).toContainText("If research data is the job:");
    await picks.first().getByRole("link", { name: "Ahrefs" }).click();
    await expect(page).toHaveURL(/#ahrefs$/);
  });
});
