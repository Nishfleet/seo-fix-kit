import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "the screen is set here, so one project is enough");

const open = async (page, path, width = 390, look = "new") => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(`${path}?look=${look}`);
};

for (const look of ["new", "old"]) {
  test(`a tool note that quotes a long value reads as one paragraph in the ${look} look`, async ({ page }) => {
    await open(page, "/tools/robots-txt", 390, look);
    await page.getByLabel("Sitemap URLs").fill(`not-a-url-${"x".repeat(90)}`);
    const note = page.locator("[data-tool-output] .note-error").first();
    await expect(note.locator(".note-clip")).toBeVisible();
    await expect(note.locator(":scope > *")).toHaveCount(2);
    const widths = await note.evaluate((node) => ({
      text: node.lastElementChild.getBoundingClientRect().width,
      note: node.getBoundingClientRect().width
    }));
    expect(widths.text).toBeGreaterThan(widths.note * 0.6);
  });
}

test("hreflang lines with errors stay out of the code, and with none left there is nothing to copy", async ({
  page
}) => {
  await open(page, "/tools/hreflang");
  await page.getByLabel("Default URL (x-default)").fill("");
  const entries = page.locator("[data-tool-form] textarea");
  const output = page.locator("[data-tool-output]");
  await entries.fill("english | https://example.com/\nen-gb\nde | https://example.com/de/");
  await expect(output.getByText("2 language versions left out")).toBeVisible();
  await expect(output.locator("[data-code]")).toHaveText(
    '<link rel="alternate" hreflang="de" href="https://example.com/de/" />'
  );
  await entries.fill("english | https://example.com/");
  await expect(output.getByText("1 language version left out")).toBeVisible();
  await expect(output.locator("[data-code], [data-copy]:enabled")).toHaveCount(0);
});

test("a disavow list with no usable line cannot be copied or downloaded", async ({ page }) => {
  await open(page, "/tools/disavow");
  await page.locator("[data-tool-form] textarea").first().fill("not a domain");
  const output = page.locator("[data-tool-output]");
  await expect(output.getByRole("button", { name: "Copy" })).toBeDisabled();
  await expect(output.getByRole("button", { name: "Download" })).toBeDisabled();
});

test("the schema example keeps the chosen type and fills it in", async ({ page }) => {
  await open(page, "/tools/schema", 1440);
  const type = page.getByLabel("Type", { exact: true });
  await type.selectOption("Product");
  await page.getByRole("button", { name: "Example" }).click();
  await expect(type).toHaveValue("Product");
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue("129.00");
  await expect(page.locator("[data-tool-output] .note-error")).toHaveCount(0);
  await expect(page.locator("[data-tool-output] [data-code]")).toContainText('"@type": "Product"');
});

test("request examples in the API reference list one body field per line and keep words whole", async ({ page }) => {
  await open(page, "/docs/api", 1440);
  const pre = page.locator("#createAudit [data-request] pre");
  await pre.scrollIntoViewIfNeeded();
  await expect(pre).toContainText(/-d '\{\n {4}"/);
  const broken = () =>
    page.locator("main [data-request] pre code").evaluateAll((blocks) =>
      blocks.flatMap((code) => {
        const walker = document.createTreeWalker(code, window.NodeFilter.SHOW_TEXT);
        const found = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          for (const word of node.data.matchAll(/[A-Za-z_]+/g)) {
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) found.push(word[0]);
          }
        return found;
      })
    );
  for (const language of ["curl", "JavaScript", "Python"]) {
    await page.locator("#createAudit").getByRole("tab", { name: language }).click();
    expect(await broken(), language).toEqual([]);
  }
});

test("while the API reference is searched, each group counts the endpoints it lists", async ({ page }) => {
  await open(page, "/docs/api", 1440);
  const nav = page.getByRole("navigation", { name: "API sections" });
  const counts = () =>
    nav.locator("details[data-filter-group]").evaluateAll((groups) =>
      groups
        .filter((group) => !group.hidden)
        .map((group) => ({
          said: Number(group.querySelector(".side-count").textContent),
          listed: group.querySelectorAll("[data-filter-item]:not([hidden])").length,
          all: group.querySelectorAll("[data-filter-item]").length
        }))
    );
  await nav.getByRole("searchbox").fill("webhook");
  const searched = await counts();
  expect(searched.some(({ listed, all }) => listed < all)).toBe(true);
  for (const { said, listed } of searched) expect(said).toBe(listed);
  await nav.getByRole("searchbox").fill("");
  for (const { said, all } of await counts()) expect(said).toBe(all);
});
