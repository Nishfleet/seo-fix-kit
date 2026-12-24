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
