import { expect, test } from "./fixtures.mjs";

const open = async (page, path, width, height = 844, look = "new") => {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=${look}`);
  await page.evaluate(() => document.fonts.ready);
};

const headerBottom = (page) => page.locator(".site-header").evaluate((node) => node.getBoundingClientRect().bottom);

test("a roadmap release lands on the changelog under that release's own date", async ({ page }) => {
  for (const width of [390, 1440]) {
    await open(page, "/roadmap", width, 900);
    const card = page.locator("main .roadmap-item", { hasText: "Released" }).first();
    const date = (await card.locator("h3").textContent()).replace("Released", "").trim();
    await card.getByRole("link", { name: "Read the changelog" }).click();
    const heading = page.locator(`main h3[id="${new URL(page.url()).hash.slice(1)}"]`);
    await expect(heading, `at ${width}`).toHaveText(date);
    const named = (await heading.getAttribute("class")) === "week-first-day";
    const shown = named ? heading.locator("xpath=preceding-sibling::h2[1]") : heading;
    await expect(shown).toContainText(date);
    await expect(shown).toBeInViewport();
    expect((await shown.boundingBox()).y).toBeGreaterThanOrEqual(await headerBottom(page));
  }
});

test("a feature card opens its page wherever it is clicked", async ({ page }) => {
  for (const width of [390, 1440]) {
    await open(page, "/features", width, 900);
    const card = page.locator("main .feature-list > li").first();
    const href = await card.locator("h2 a").getAttribute("href");
    const picture = await card.locator("img").boundingBox();
    await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2);
    await expect(page, `at ${width}`).toHaveURL(new URL(href, page.url()).href);
  }
});

test("a blog post offers its contents under the headline where the side list is hidden", async ({ page }) => {
  for (const width of [320, 390, 820]) {
    await open(page, "/blog/soft-404-errors", width);
    const jump = page.locator("main .toc-jump");
    await expect(page.locator("main .legal-toc")).toBeHidden();
    await expect(jump.locator("summary"), `at ${width}`).toBeVisible();
    await expect(jump.locator("nav")).toBeHidden();
    await jump.locator("summary").click();
    const last = jump.locator("a").last();
    const target = await last.getAttribute("href");
    await last.click();
    await expect(page.locator(target), `at ${width}`).toBeInViewport();
  }
  await open(page, "/blog/soft-404-errors", 1440, 900);
  await expect(page.locator("main .toc-jump")).toBeHidden();
  await expect(page.locator("main .legal-toc")).toBeVisible();
});

test("the closing check form says what is wrong directly under its field", async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await open(page, "/blog", width, 900);
    const form = page.locator("form.nl-end-check");
    await form.getByRole("button").click();
    const error = page.locator("#end-check-error");
    await expect(error).toBeVisible();
    const input = await form.locator("input").boundingBox();
    const note = await error.boundingBox();
    const button = await form.getByRole("button").boundingBox();
    const under = note.y - (input.y + input.height);
    expect(under, `at ${width}`).toBeGreaterThanOrEqual(0);
    expect(under, `at ${width}`).toBeLessThanOrEqual(12);
    if (button.y >= input.y + input.height) expect(button.y).toBeGreaterThanOrEqual(note.y + note.height);
    else expect(Math.abs(button.y - input.y)).toBeLessThanOrEqual(2);
  }
});

test("HTML named in glossary text is set as code", async ({ page }) => {
  await open(page, "/glossary/canonical-tag", 390);
  await expect(page.locator("main .lead code")).toHaveText('<link rel="canonical">');
  await open(page, "/glossary", 320);
  for (const snippet of ['<meta name="description">', '<script type="application/ld+json">'])
    await expect(page.locator("main .growth-terms code", { hasText: snippet })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a phone's checklist preview names each area once and leaves out the repeated status", async ({ page }) => {
  await open(page, "/templates/technical-seo-checklist", 390);
  const table = page.locator("main .csv-table");
  const areas = await table
    .locator("tbody td:first-child")
    .evaluateAll((cells) =>
      cells.filter((cell) => cell.getBoundingClientRect().height > 2).map((cell) => cell.textContent)
    );
  expect(areas).toEqual([...new Set(areas)]);
  expect(areas.length).toBeGreaterThan(1);
  await expect(table.locator("tbody td.csv-status").first()).toBeHidden();
  await expect(page.locator("main .csv-note")).toContainText("Every row starts with Status: Not started.");
  await open(page, "/templates/technical-seo-checklist", 1440, 900);
  await expect(table.locator("tbody td.csv-status").first()).toBeVisible();
  expect((await table.locator("tbody td.csv-status").first().boundingBox()).height).toBeGreaterThan(20);
  await expect(page.locator("main .csv-shared")).toBeHidden();
});

for (const look of ["new", "old"]) {
  test(`a sent free fix request shows its title clear of the header without scripts in the ${look} look`, async ({
    browser
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    for (const [width, height] of [
      [390, 844],
      [1440, 700]
    ]) {
      await open(page, "/agencies?request=sent", width, height, look);
      await expect(page.locator(".free-fix-sent")).toBeInViewport();
      const title = await page.locator("#free-fix-title").boundingBox();
      expect(title.y, `at ${width}`).toBeGreaterThanOrEqual(await headerBottom(page));
    }
    await context.close();
  });

  test(`the home page's skip link moves focus to the main content in the ${look} look`, async ({ page }) => {
    await open(page, "/", 1440, 900, look);
    await page.waitForLoadState("networkidle");
    if (look === "new") await expect(page.locator(".nh")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.locator(".site-skip")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
  });
}

test("the account recovery form labels its fields like the other public forms", async ({ page }) => {
  for (const width of [390, 1440]) {
    await open(page, "/account/recovery", width);
    const labels = page.locator("main .stacked-form label");
    for (const label of await labels.all()) await expect(label).toHaveCSS("font-weight", "600");
    const first = await page.locator("#recovery-account").boundingBox();
    const second = await labels.nth(1).boundingBox();
    const field = await page.locator("#recovery-contact").boundingBox();
    const between = second.y - (first.y + first.height);
    const own = field.y - (second.y + second.height);
    expect(between - own, `at ${width}`).toBeGreaterThanOrEqual(8);
  }
});
