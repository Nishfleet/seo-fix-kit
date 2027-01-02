import { expect, test } from "./fixtures.mjs";

const LONG = `https://${"a".repeat(705)}`;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?look=new");
});

test("the sitemap generator encodes spaces, leaves out lines that are not URLs and keeps Download off until every line is fixed", async ({
  page
}) => {
  await page.goto("/tools/sitemap-generator");
  const urls = page.locator("#tool-urls");
  const output = page.locator("[data-tool-output]");
  await urls.fill("https://example.com/a page with spaces\nnot-a-url");
  await expect(output.locator("pre")).toContainText("<loc>https://example.com/a%20page%20with%20spaces</loc>");
  await expect(output.locator("pre")).not.toContainText("not-a-url");
  await expect(output).toContainText("1 line skipped.");
  await expect(output.getByRole("button", { name: "Download" })).toBeDisabled();
  await urls.fill("https://example.com/a page with spaces");
  await expect(output.getByRole("button", { name: "Download" })).toBeEnabled();
  await urls.fill("not-a-url\nalso wrong");
  await expect(output).toContainText("2 lines skipped.");
  await expect(output.getByRole("button", { name: "Download" })).toBeDisabled();
  await expect(output.getByRole("button", { name: "Copy" })).toBeDisabled();
});

for (const slug of ["serp-preview", "meta-tags"]) {
  test(`the ${slug} preview cuts a long title with no spaces by width, not down to its scheme`, async ({ page }) => {
    await page.goto(`/tools/${slug}`);
    await page.locator("#tool-title").fill(LONG);
    const titles = page.locator(".serp-title");
    await expect(titles).toHaveCount(2);
    for (const title of await titles.all()) await expect(title).toHaveText(/^https:\/\/a{30,}\.\.\.$/);
  });
}

test("the Open Graph preview clamps a long title to two lines and the description to two", async ({ page }) => {
  await page.goto("/tools/open-graph");
  await page.locator("#tool-image").fill("");
  await page.locator("#tool-title").fill(LONG);
  await page.locator("#tool-description").fill(Array.from({ length: 120 }, () => "words").join(" "));
  const lines = (selector) =>
    page
      .locator(selector)
      .evaluate((node) =>
        Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
      );
  await expect.poll(() => lines(".og-card figcaption > strong")).toBe(2);
  await expect.poll(() => lines(".og-card figcaption > span")).toBe(2);
});

test("keyword density names a long keyword once and does not call an 11-word text stuffed", async ({ page }) => {
  await page.goto("/tools/keyword-density");
  await page.locator("#tool-text").fill(`${LONG} one two three four five six seven eight nine ten`);
  await page.locator("#tool-keyword").fill(LONG);
  const output = page.locator("[data-tool-output]");
  await expect(output.locator(".tool-summary")).toContainText("…");
  expect((await output.innerText()).match(/https:\/\/a+/g)).toHaveLength(1);
  await expect(output).not.toContainText("stuffed");
  await expect(output).toContainText("Density is only judged from 80 words up");
});

test("the keyword density tables keep a very long word to a few lines on the narrowest phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/tools/keyword-density");
  await page.locator("#tool-text").fill("x".repeat(3000));
  const cell = page.locator("[data-tool-output] tbody th").first();
  await expect(cell).toContainText("…");
  expect((await cell.boundingBox()).height).toBeLessThan(200);
});

test("the meta description box shows whole lines, with none cut in half", async ({ page }) => {
  await page.goto("/tools/meta-tags");
  const box = page.locator("#tool-description");
  const fits = () => box.evaluate((area) => area.scrollHeight <= area.clientHeight);
  await expect.poll(fits).toBe(true);
  await box.fill(`${await box.inputValue()} Free returns for 60 days and free delivery over $50 on every order.`);
  await expect.poll(fits).toBe(true);
});

test("a live tool asks for an address in the same words as the page check when the field is empty", async ({
  page
}) => {
  await page.goto("/tools/redirect-checker");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.locator(".tool-field-error")).toHaveText(
    "Enter the address of a public page, like example.com/about."
  );
});
