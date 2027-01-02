import { expect, test } from "./fixtures.mjs";

const LISTS = [
  ["/tools", "robots"],
  ["/checks", "title"],
  ["/integrations", "wordpress"],
  ["/glossary", "canonical"],
  ["/docs/api", "audits"]
];

const openList = async (page) => {
  const toggle = page.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  return page.locator("main .list-filter input");
};

const shown = (page) =>
  page
    .locator("main [data-filter-item]")
    .evaluateAll((items) => items.flatMap((item, at) => (item.hidden ? [] : [at])));

for (const [path, word] of LISTS) {
  test(`the find box on ${path} reads past sentence punctuation and angle brackets`, async ({ page }) => {
    await page.goto(`${path}?look=new`);
    const input = await openList(page);
    await input.fill(word);
    const bare = await shown(page);
    expect(bare.length).toBeGreaterThan(0);
    for (const term of [`${word}?`, `${word}.`, `<${word}>`, `<${word}>?`]) {
      await input.fill("");
      await input.fill(term);
      expect(await shown(page), term).toEqual(bare);
    }
  });
}

test("the help centre search reads past sentence punctuation and angle brackets", async ({ page }) => {
  await page.goto("/docs?look=new");
  const input = page.getByRole("searchbox", { name: "Search the help centre" });
  const count = page.locator("#help-count");
  await input.fill("passkey");
  await expect(count).toHaveText(/^\d+ articles?$/);
  const bare = await count.textContent();
  for (const term of ["passkey?", "passkey.", "<passkey>"]) {
    await input.fill("");
    await input.fill(term);
    await expect(count, term).toHaveText(bare);
  }
  for (const term of ["passkey?", "<passkey>"]) {
    await page.goto(`/docs?look=new&q=${encodeURIComponent(term)}`);
    await expect(count, term).toHaveText(bare);
    await expect(input).toHaveValue(term);
  }
});

test("the API reference finds an endpoint by the operation and SDK method names printed under it", async ({ page }) => {
  await page.goto("/docs/api?look=new");
  const input = await openList(page);
  for (const term of ["listAudits", "list_audits", "seo.listAudits", "seo.list_audits(…)"]) {
    await input.fill(term);
    await expect(page.locator('main .side-api a[href="#listAudits"]'), term).toBeVisible();
  }
});
