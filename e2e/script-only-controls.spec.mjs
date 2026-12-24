import { FREE_TOOLS, defaultValues } from "../shared/free-tools/catalog.js";
import { expect, test } from "./fixtures.mjs";

const GENERATORS = FREE_TOOLS.filter((tool) => !tool.live && !tool.checklist && tool.generate)
  .filter((tool) => tool.generate(defaultValues(tool)).code)
  .map((tool) => tool.slug);

const NEW_LOOK_CONTROLS = [
  { path: "/ai-prompts", control: ".prompt-copy" },
  { path: "/docs/mcp", control: ".code-copy" },
  { path: "/integrations", control: ".group-chips button" },
  { path: "/roadmap", control: ".roadmap-more" }
];

for (const javaScriptEnabled of [false, true]) {
  test(`with JavaScript ${javaScriptEnabled ? "on the copy, download and show-all controls show" : "off the copy, download and show-all controls are hidden and the folded content shows"}`, async ({
    browser,
    baseURL
  }) => {
    test.setTimeout(120_000);
    expect(GENERATORS.length).toBeGreaterThanOrEqual(10);
    const context = await browser.newContext({ baseURL, javaScriptEnabled, viewport: { width: 390, height: 900 } });
    const page = await context.newPage();
    const shown = async (locator, label) => {
      const count = await locator.count();
      expect(count, label).toBeGreaterThan(0);
      for (const item of await locator.all()) {
        if (javaScriptEnabled) await expect(item, label).toBeVisible();
        else await expect(item, label).toBeHidden();
      }
    };
    for (const look of ["old", "new"]) {
      await page.goto(`/?look=${look}`);
      for (const slug of GENERATORS) {
        await page.goto(`/tools/${slug}`);
        await shown(page.locator("[data-tool-output] .tool-code-actions button"), `${look} /tools/${slug}`);
      }
      await page.goto("/tools/seo-checklist");
      await shown(page.locator("[data-reset-checklist]"), `${look} checklist`);
    }
    for (const { path, control } of NEW_LOOK_CONTROLS) {
      await page.goto(path);
      await expect(page.locator("html"), path).toHaveAttribute("data-look", "new");
      await shown(page.locator(`main ${control}`), path);
    }
    if (!javaScriptEnabled) {
      await page.goto("/roadmap");
      for (const item of await page.locator("main .roadmap-item").all()) await expect(item).toBeVisible();
      await page.goto("/integrations");
      const groups = page.locator("main .growth-section[data-filter-group]");
      expect(await groups.count()).toBeGreaterThan(1);
      for (const group of await groups.all()) await expect(group).toBeVisible();
    }
    await context.close();
  });
}

test("the Open Graph preview loads a relative image from the page's own site and never loads a value that isn't an address", async ({
  page
}) => {
  const asked = [];
  page.on("request", (request) => {
    if (request.resourceType() === "image") asked.push(request.url());
  });
  await page.route("https://ridgeline.example/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64"
      )
    })
  );
  await page.goto("/tools/open-graph");
  const output = page.locator("[data-tool-output]");
  const image = page.getByLabel("Image URL (1200 × 630 px)");
  await image.fill("not a url");
  await expect(output.locator(".og-image")).toHaveText("Image URL isn’t a web address");
  await expect(output.getByText("The image URL must be a full address starting with https://.")).toBeVisible();
  await image.fill("/og/relative.png");
  await expect(output.locator(".og-image img")).toHaveAttribute("src", "https://ridgeline.example/og/relative.png");
  await expect(output.getByText(/"\/og\/relative\.png" is relative/)).toBeVisible();
  await page.getByLabel("Page URL").fill("");
  await expect(output.locator(".og-image")).toHaveText("Image URL isn’t a web address");
  const origin = new URL(page.url()).origin;
  expect(asked.filter((url) => url.startsWith(`${origin}/tools/not`) || url === `${origin}/og/relative.png`)).toEqual(
    []
  );
});

test("the hreflang generator quotes a wrong code exactly as typed", async ({ page }) => {
  await page.goto("/tools/hreflang");
  const entries = page.locator("#tool-entries");
  await entries.fill("english-version | https://site.example/\nen_gb | https://site.example/uk/");
  const output = page.locator("[data-tool-output]");
  await expect(output.getByText('"english-version" is not a valid language code', { exact: false })).toBeVisible();
  await expect(output.locator("[data-code]")).toContainText('hreflang="english-version"');
  await expect(output.locator("[data-code]")).toContainText('hreflang="en-GB"');
  await expect(output).not.toContainText("VERSION");
});

test("the robots.txt tester says in words when no group or rule applies", async ({ page }) => {
  await page.goto("/tools/robots-txt-tester");
  await page.locator("#tool-robots").fill("Sitemap: https://site.example/sitemap.xml");
  const verdict = page.locator(".verdict");
  await expect(verdict).toContainText("No group applies");
  await expect(verdict).toContainText("No rule matched");
  await expect(verdict).not.toContainText("None");
});
