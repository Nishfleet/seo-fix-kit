import { expect, test } from "./fixtures.mjs";

const DESK = { viewport: { width: 1440, height: 900 } };
const phone = (width, height) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

const boxOf = (locator) =>
  locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height };
  });

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("on phones a tool panel's Example and Clear line up with the panel heading by their edge, or keep a full gap beside it", async ({
  browser,
  baseURL
}) => {
  for (const width of [320, 390]) {
    const { context, page } = await newLook(browser, baseURL, phone(width, 844));
    for (const slug of ["redirect-checker", "meta-tags", "utm-builder"]) {
      await page.goto(`/tools/${slug}`);
      const head = page.locator("main .tool-panel-head").first();
      const heading = await boxOf(head.locator("h2"));
      const actions = await boxOf(head.locator(".actions"));
      const where = `${slug} at ${width}px`;
      if (actions.top >= heading.bottom - 1)
        expect(Math.abs(actions.left - heading.left), where).toBeLessThanOrEqual(1);
      else expect(actions.left - heading.right, where).toBeGreaterThanOrEqual(12);
    }
    await context.close();
  }
});

test("a finished live check brings its Result heading clear of the sticky header and announces its outcome, with focus left on Check", async ({
  browser,
  baseURL
}) => {
  for (const [width, height] of [
    [390, 844],
    [820, 1180]
  ]) {
    const { context, page } = await newLook(browser, baseURL, phone(width, height));
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({
        json: { url: "https://shop.example/", finalUrl: "https://shop.example/", status: 200, chain: [], headers: {} }
      })
    );
    await page.goto("/tools/redirect-checker");
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const status = page.locator("[data-tool-output] .tool-status");
    await expect(status).toHaveText("Checked");
    await expect(page.locator("[data-tool-live]"), `${width}px`).toHaveText("Checked.");
    await expect(page.locator("[data-tool-run]")).toBeFocused();
    await expect
      .poll(async () => {
        const header = await boxOf(page.locator(".site-header"));
        const title = await boxOf(page.locator("#tool-output-title"));
        return title.top >= header.bottom && title.top < height;
      }, `${width}px`)
      .toBe(true);
    await context.close();
  }
});

test("without JavaScript a live tool's result panel never asks you to press a Check button that is not there", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, { ...phone(390, 844), javaScriptEnabled: false });
  await page.goto("/tools/redirect-checker");
  const panel = page.locator("main .tool-output-panel");
  const note = await panel.evaluate((node) =>
    [...node.querySelectorAll("p:not([aria-live]), li")]
      .filter((child) => child.getClientRects().length && child.getBoundingClientRect().height > 0)
      .map((child) => child.textContent.trim())
  );
  expect(note).toEqual(["The result appears here once JavaScript is on and the check has run."]);
  await context.close();
});

test("hub search boxes sit in the first screen of a phone, before the picture, and under the lead on a wide screen", async ({
  browser,
  baseURL
}) => {
  const hubs = [
    ["/integrations", "Find a tool you use"],
    ["/checks", "Find a check"],
    ["/tools", "Find a tool"],
    ["/glossary", "Find a term"]
  ];
  for (const [width, height] of [
    [390, 844],
    [320, 667]
  ]) {
    const { context, page } = await newLook(browser, baseURL, phone(width, height));
    for (const [path, label] of hubs) {
      await page.goto(path);
      const box = await boxOf(page.getByRole("searchbox", { name: label, exact: true }));
      expect(box.bottom, `${path} at ${width}x${height}`).toBeLessThanOrEqual(height);
      const art = page.locator("main [data-hero-art]");
      if (await art.count()) expect((await boxOf(art)).top, path).toBeGreaterThan(box.bottom);
    }
    await context.close();
  }
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const [path, label] of hubs) {
    await page.goto(path);
    const field = page.getByRole("searchbox", { name: label, exact: true });
    const box = await boxOf(field);
    const above = await field.evaluate((node) => {
      const block = node.closest(".list-tools") || node.closest(".list-filter");
      return block.previousElementSibling.getBoundingClientRect().bottom;
    });
    expect(box.top - above, `${path}: straight under the lead or the hero's buttons`).toBeGreaterThanOrEqual(16);
    expect(box.top - above, path).toBeLessThanOrEqual(40);
    const art = page.locator("main [data-hero-art]");
    if (await art.count())
      expect(box.right, `${path}: under the lead, beside the picture`).toBeLessThan((await boxOf(art)).left);
  }
  await context.close();
});

test("the myths page and a template page open with their first block in the hero, inside the first screen", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const [path, heading] of [
    ["/seo-myths", "The 7 myths on this page"],
    ["/templates/technical-seo-checklist", "Use it when"]
  ]) {
    await page.goto(path);
    const panel = page.locator("main .hero .hero-panel");
    await expect(panel, path).toContainText(heading);
    const box = await boxOf(panel);
    const title = await boxOf(page.locator("main h1"));
    expect(box.top, path).toBeLessThan(900);
    expect(box.top < title.bottom || box.left < title.right, path).toBe(true);
  }
  await page.goto("/templates/technical-seo-checklist");
  const panel = await boxOf(page.locator("main .hero .hero-panel"));
  const title = await boxOf(page.locator("main h1"));
  expect(panel.left, "the template's panel sits beside the headline").toBeGreaterThan(title.right - 1);
  await context.close();
});

test("an issue picture with three checks lists all three on a phone, and an integration picture keeps its setup steps", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, phone(390, 844));
  await page.goto("/issues/core-web-vitals");
  const rows = page.locator("main [data-hero-art] .art-row");
  await expect(rows).toHaveCount(3);
  expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(3);
  await page.goto("/integrations/microsoft-clarity");
  const steps = page.locator("main [data-hero-art] .art-steps i");
  await expect(steps).toHaveCount(3);
  for (const step of await steps.all()) await expect(step).toBeVisible();
  await expect(page.locator("main [data-hero-art] .art-facts")).toContainText("Free with any account.");
  await context.close();
});

test("on a 320px phone each line of the home page's fix code wraps to two lines at most", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, phone(320, 700));
  await page.goto("/");
  const lines = page.locator(".nh .crawl-demo-fix ins");
  await expect(lines.first()).toBeVisible();
  const counts = await lines.evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight)))
  );
  expect(counts).toEqual([2, 2]);
  await context.close();
});

test("pricing on phones keeps one short lead under the headline, puts the rest after the plans, and names all six fix files", async ({
  browser,
  baseURL
}) => {
  for (const width of [320, 390]) {
    const { context, page } = await newLook(browser, baseURL, phone(width, 844));
    await page.goto("/pricing");
    const title = await boxOf(page.locator("main h1"));
    const lead = await boxOf(page.locator("main .lead"));
    const plans = await boxOf(page.locator("main .plans"));
    const more = await boxOf(page.locator("main .lead-more"));
    expect(lead.top, `${width}px`).toBeGreaterThan(title.bottom);
    expect(lead.bottom, `${width}px`).toBeLessThan(plans.top);
    expect(more.top, `${width}px`).toBeGreaterThan(plans.bottom);
    const files = page.locator("main [data-hero-art] .art-files b");
    await expect(files).toHaveCount(6);
    expect(await files.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(6);
    await context.close();
  }
});
