import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

async function open(browser, baseURL, path, width, options = {}) {
  const context = await browser.newContext({
    baseURL,
    reducedMotion: "reduce",
    viewport: { width, height: 900 },
    ...options
  });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
}

const cut = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent.trim())
  );

for (const width of [320, 390, 1440]) {
  test(`keyword density keeps every column of its results inside the panel at ${width}px`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await open(browser, baseURL, "/tools/keyword-density", width);
    const long = "supercalifragilisticexpialidocioussupercalifragilisticexpialido internationalisation ";
    await page.locator("#tool-text").fill(long.repeat(3));
    const output = page.locator("[data-tool-output]");
    await expect(output.locator(".tool-table").first()).toContainText("internationalisation");
    const spill = await output.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return [...node.querySelectorAll(".tool-table :is(th, td)")]
        .map((cell) => cell.getBoundingClientRect())
        .filter((cell) => cell.right > box.right + 0.5 || cell.left < box.left - 0.5).length;
    });
    expect(spill).toBe(0);
    await context.close();
  });
}

for (const width of [320, 390, 820]) {
  test(`a stacked closing panel keeps a gap between its words and its buttons at ${width}px`, async ({
    browser,
    baseURL
  }) => {
    for (const path of ["/pricing", "/about", "/integrations"]) {
      const { context, page } = await open(browser, baseURL, path, width);
      const end = page.locator("main .nl-end");
      const words = await end.locator(".nl-end-copy p").boundingBox();
      const button = await end.locator(".btn").first().boundingBox();
      expect(button.y - (words.y + words.height), path).toBeGreaterThanOrEqual(20);
      await context.close();
    }
  });
}

for (const width of [1024, 1440]) {
  test(`a closing panel puts its buttons beside its words at ${width}px`, async ({ browser, baseURL }) => {
    for (const path of [
      "/check",
      "/agencies",
      "/demo",
      "/status",
      "/press",
      "/support",
      "/agent-skills",
      "/features",
      "/features/fix-pack"
    ]) {
      const { context, page } = await open(browser, baseURL, path, width);
      const end = page.locator("main .site-cta");
      const panel = await end.boundingBox();
      const words = await end.locator("h2").boundingBox();
      const actions = await end.locator(".site-cta-actions").boundingBox();
      expect(actions.x, path).toBeGreaterThanOrEqual(words.x + words.width);
      expect(actions.x + actions.width, path).toBeGreaterThan(panel.x + panel.width * 0.85);
      await context.close();
    }
  });
}

for (const width of [390, 1440]) {
  test(`text on a white panel inside a tinted band stands off its edge at ${width}px`, async ({ browser, baseURL }) => {
    for (const [path, selector] of [
      ["/tools", "ul.row-list"],
      ["/integrations", "ul.row-list"],
      ["/changelog", "details.fold"],
      ["/best-seo-tools-for-agencies", "section.tool-summary"],
      ["/templates/technical-seo-checklist", ".csv-table"]
    ]) {
      const { context, page } = await open(browser, baseURL, path, width);
      const inset = await page
        .locator(`main [data-band] ${selector}, main ${selector}[data-band]`)
        .first()
        .evaluate((panel) => {
          const edge = panel.getBoundingClientRect().left;
          const walker = document.createTreeWalker(panel, window.NodeFilter.SHOW_TEXT);
          let least = Infinity;
          for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            if (!text.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(text);
            for (const box of range.getClientRects())
              if (box.width > 1 && box.height > 1) least = Math.min(least, box.left - edge);
          }
          return least;
        });
      expect(inset, path).toBeGreaterThanOrEqual(12);
      await context.close();
    }
  });
}

test("Check a page stays on one line in the header at 320px, with a mouse or a finger", async ({
  browser,
  baseURL
}) => {
  for (const options of [{}, { hasTouch: true, isMobile: true }]) {
    const { context, page } = await open(browser, baseURL, "/about", 320, options);
    const lines = await page.locator(".site-header .header-cta").evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
    });
    expect(lines).toBe(1);
    const button = await page.locator(".site-header .header-cta").boundingBox();
    const menu = await page.locator(".site-header .site-menu-button").boundingBox();
    expect(menu.x).toBeGreaterThanOrEqual(button.x + button.width);
    expect(menu.x + menu.width).toBeLessThanOrEqual(320);
    await context.close();
  }
});

test("nested items on the privacy page use the same ink as the items above them", async ({ browser, baseURL }) => {
  const { context, page } = await open(browser, baseURL, "/privacy", 1440);
  const inks = await page
    .locator("main li li")
    .evaluateAll((items) => [
      ...new Set(
        items.map(
          (item) => `${getComputedStyle(item).color} ${getComputedStyle(item.parentElement.closest("li")).color}`
        )
      )
    ]);
  expect(inks.length).toBeGreaterThan(0);
  for (const pair of inks) expect(pair).toMatch(/^(rgb\([^)]*\)) \1$/);
  await context.close();
});

for (const width of [390, 1440]) {
  test(`the llms.txt example summary shows in full at ${width}px`, async ({ browser, baseURL }) => {
    const { context, page } = await open(browser, baseURL, "/tools/llms-txt", width);
    const field = page.getByLabel("One-line summary");
    await expect(field).toHaveValue(/fitted on a treadmill in store\.$/);
    const hidden = await field.evaluate((node) => [
      node.scrollWidth - node.clientWidth,
      node.scrollHeight - node.clientHeight
    ]);
    expect(Math.max(...hidden)).toBeLessThanOrEqual(1);
    await context.close();
  });
}

for (const width of [320, 390, 1024, 1440]) {
  test(`every header name stays whole inside its tile at ${width}px`, async ({ browser, baseURL }) => {
    const { context, page } = await open(browser, baseURL, "/tools/http-header-checker", width);
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({
        json: {
          url: "https://shop.example/",
          finalUrl: "https://shop.example/",
          status: 200,
          headers: {
            "content-type": "text/html",
            "content-encoding": "br",
            "strict-transport-security": "max-age=31536000",
            "content-security-policy": "default-src 'self'",
            "x-content-type-options": "nosniff"
          }
        }
      })
    );
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const names = page.locator("[data-tool-output] .tool-stats dt");
    await expect(names.filter({ hasText: "content-encoding" })).toBeVisible();
    expect(await cut(names)).toEqual([]);
    await context.close();
  });
}

test("the 404 and schema cards show their addresses and filename in full at 1024px", async ({ browser, baseURL }) => {
  const lost = await open(browser, baseURL, "/no-such-page", 1024);
  await expect(lost.page.locator(".result-row code").nth(1)).toHaveText("Linked from somewhere");
  expect(await cut(lost.page.locator(".result-row code"))).toEqual([]);
  await lost.context.close();
  const schema = await open(browser, baseURL, "/tools/schema", 1024);
  const name = schema.page.locator(".tool-code-bar > span:first-child");
  await expect(name).toHaveText("localbusiness-schema.html");
  expect(await cut(name)).toEqual([]);
  await schema.context.close();
});

for (const width of [390, 1440]) {
  test(`the case study gives the section under its score panel full spacing at ${width}px`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await open(browser, baseURL, "/proof", width);
    const panel = await page.locator("main .score-steps").boundingBox();
    const heading = await page.locator("main .score-steps ~ section h2").first().boundingBox();
    expect(heading.y - (panel.y + panel.height)).toBeGreaterThanOrEqual(44);
    await context.close();
  });
}
