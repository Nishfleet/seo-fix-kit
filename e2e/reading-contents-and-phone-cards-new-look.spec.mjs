import { expect, test } from "./fixtures.mjs";

const open = async (page, path, width, height = 844) => {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}?look=new`);
  await page.evaluate(() => document.fonts.ready);
};

for (const path of ["/privacy", "/terms", "/dpa", "/security"]) {
  test(`${path} offers its contents under the headline where the side list is hidden`, async ({ page }) => {
    for (const width of [320, 390, 820]) {
      await open(page, path, width);
      const jump = page.locator("main .toc-jump");
      await expect(page.locator("main .legal-toc")).toBeHidden();
      await expect(jump.locator("summary")).toBeInViewport();
      await expect(jump.locator("nav")).toBeHidden();
      await jump.locator("summary").click();
      const last = jump.locator("a").last();
      const target = await last.getAttribute("href");
      await last.click();
      await expect(page.locator(target), `at ${width}`).toBeInViewport();
    }
    await open(page, path, 1440, 900);
    await expect(page.locator("main .toc-jump")).toBeHidden();
    await expect(page.locator("main .legal-toc")).toBeVisible();
  });
}

test("a live tool's example starts level with the steps beside it", async ({ page }) => {
  for (const width of [1024, 1440]) {
    for (const path of ["/tools/indexability-checker", "/tools/structured-data-validator"]) {
      await open(page, path, width, 900);
      const title = await page.locator("#how-title").boundingBox();
      const art = await page.locator("main .hero-art").boundingBox();
      expect(Math.abs(art.y - title.y), `${path} at ${width}`).toBeLessThanOrEqual(2);
    }
  }
});

test("a phone's example verdict has the same room above and below it", async ({ page }) => {
  for (const width of [320, 390]) {
    for (const path of ["/tools", "/tools/indexability-checker", "/tools/ai-crawler-checker"]) {
      await open(page, path, width);
      const room = await page
        .locator("main .art-result .tool-preview.verdict")
        .first()
        .evaluate((box) => {
          const outer = box.getBoundingClientRect();
          const line = box.querySelector(".verdict-headline").getBoundingClientRect();
          const result = box.closest(".art-result").getBoundingClientRect();
          return {
            above: line.top - outer.top,
            below: outer.bottom - line.bottom,
            after: result.bottom - outer.bottom
          };
        });
      expect(Math.abs(room.above - room.below), `${path} at ${width}`).toBeLessThanOrEqual(2);
      expect(room.after, `${path} at ${width}`).toBeLessThanOrEqual(room.above + 2);
    }
  }
});

test("the disclosure box on the agency tools list is only as wide as its text needs", async ({ page }) => {
  await open(page, "/best-seo-tools-for-agencies", 1440, 900);
  const room = await page.locator("main .list-disclosure").evaluate((box) => {
    const range = document.createRange();
    range.selectNodeContents(box);
    const text = Math.max(...[...range.getClientRects()].map((line) => line.right));
    return box.getBoundingClientRect().right - text;
  });
  expect(room).toBeLessThan(120);
});

test("each week on the changelog chart keeps its date on one line on a phone", async ({ page }) => {
  for (const width of [320, 390]) {
    await open(page, "/changelog", width);
    const lines = await page
      .locator("main .art-tally li:not(.art-more) > span:first-child")
      .evaluateAll((labels) =>
        labels
          .filter((label) => label.getClientRects().length)
          .map((label) => Math.round(label.offsetHeight / parseFloat(getComputedStyle(label).lineHeight)))
      );
    expect(lines.length).toBeGreaterThan(2);
    expect(lines, `at ${width}`).toEqual(lines.map(() => 1));
  }
});

test("a feature page's list dividers run to the end of the list", async ({ page }) => {
  for (const slug of ["ai-answer-tracking", "fix-pack", "autopilot", "link-outreach"]) {
    await open(page, `/features/${slug}`, 1440, 900);
    const short = await page
      .locator("main .check-list > li")
      .evaluateAll((rows) =>
        rows.map((row) =>
          Math.round(row.parentElement.getBoundingClientRect().right - row.getBoundingClientRect().right)
        )
      );
    expect(short, slug).toEqual(short.map(() => 0));
  }
});

test("the narrowest phones show feature card pictures close to their own size", async ({ page }) => {
  await open(page, "/features", 320);
  for (const image of await page.locator("main .feature-list img").all()) {
    const width = await image.evaluate((node) => node.clientWidth);
    expect(width / 280).toBeGreaterThan(0.9);
    expect(width).toBeLessThanOrEqual(280);
  }
});

test("account recovery shows its headline at once without scripts", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto("/account/recovery?look=new");
  expect(await page.locator("h1").evaluate((node) => getComputedStyle(node).visibility)).toBe("visible");
  await page.fill("#recovery-account", "owner@fernwaysupply.example");
  await page.fill("#recovery-contact", "contact@fernwaysupply.example");
  await page.locator("main form button").click();
  expect(await page.locator("h1").evaluate((node) => getComputedStyle(node).visibility)).toBe("visible");
  await context.close();
});
