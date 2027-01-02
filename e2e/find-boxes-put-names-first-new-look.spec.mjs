import { expect, test } from "./fixtures.mjs";

const openList = async (page) => {
  const toggle = page.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  return page.locator("main .list-filter input");
};

const shown = (page) => page.locator("main [data-filter-item]:not([hidden])");

test("the check finder lists checks named by the word, not every check in an area that has it", async ({ page }) => {
  await page.goto("/checks?look=new");
  const input = await openList(page);
  await input.fill("title");
  await expect(shown(page).filter({ hasText: "Generic title" })).toHaveCount(1);
  expect(await shown(page).count()).toBeLessThan(20);
  await input.fill("orphan");
  await expect(shown(page).filter({ hasText: "Low-inbound pages" })).toHaveCount(1);
  await input.fill("word count");
  await expect(shown(page).filter({ hasText: "Thin rendered content" })).toHaveCount(1);
});

test("the check finder shows an area's checks when only the area is named", async ({ page }) => {
  await page.goto("/checks?look=new");
  const input = await openList(page);
  await input.fill("accessibility");
  await expect(shown(page).filter({ hasText: "must have alternative text" }).first()).toBeAttached();
  expect(await shown(page).count()).toBeGreaterThan(50);
});

test("the glossary finder leaves out definitions that only hold a longer or shorter word", async ({ page }) => {
  await page.goto("/glossary?look=new");
  const input = await openList(page);
  for (const [word, named, other] of [
    ["headings", "heading-hierarchy", "x-robots-tag"],
    ["thin", "thin-content", "entity"],
    ["alt", "alt-text", "hreflang"]
  ]) {
    await input.fill(word);
    await expect(shown(page).locator(`a[href$="/glossary/${named}"]`), word).toHaveCount(1);
    await expect(shown(page).locator(`a[href$="/glossary/${other}"]`), word).toHaveCount(0);
  }
});

test("the endpoint finder answers the words developers type", async ({ page }) => {
  await page.goto("/docs/api?look=new");
  const input = await openList(page);
  for (const [term, href] of [
    ["auth", "#start"],
    ["rate limit", "#errors"],
    ["pdf", "#createClientLink"],
    ["wordpress", "#getCmsFixes"]
  ]) {
    await input.fill(term);
    await expect(shown(page).locator(`a[href="${href}"]`), term).toHaveCount(1);
  }
});

test("the help centre finds the report article by core web vitals", async ({ page }) => {
  await page.goto("/docs?look=new");
  await page.getByRole("searchbox", { name: "Search the help centre" }).fill("core web vitals");
  await expect(page.locator('[data-help-card][data-slug="read-report"]')).toBeVisible();
});

test("the help centre leaves out articles that only hold part of a word a title has", async ({ page }) => {
  await page.goto("/docs?look=new");
  await page.getByRole("searchbox", { name: "Search the help centre" }).fill("cancellation");
  await expect(page.locator('[data-help-card][data-slug="billing"]')).toBeVisible();
  await expect(page.locator('[data-help-card][data-slug="teammates"]')).toBeHidden();
});
