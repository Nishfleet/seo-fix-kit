import { expect, test } from "./fixtures.mjs";

const holdScript = async (page, pattern) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return release;
};

test.describe("the preview paints from its HTML", () => {
  test.use({ allowFailedRequests: true });

  test("the home preview shows today's page with scripts off @old-look", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-boot", "new");
    await expect(page.locator("#root > .landing h1")).toBeVisible();
    await context.close();
  });

  test("the home preview falls back to today's page when the new home can't load @old-look", async ({ page }) => {
    await page.route(/\/assets\/NewHomePage-[^/]*\.js$/, (route) =>
      route.fulfill({ status: 404, contentType: "text/javascript", body: "" })
    );
    await page.goto("/?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-boot", "old");
    await expect(page.locator("#root .landing h1").first()).toBeVisible();
    await expect(page.locator(".nh")).toHaveCount(0);
  });

  test("the home preview falls back to today's page soon after load when its app never starts @old-look", async ({
    page
  }) => {
    await page.route(/\/assets\/index-[^/]*\.js$/, (route) =>
      route.fulfill({ status: 200, contentType: "text/javascript", body: "export {};" })
    );
    await page.goto("/?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-boot", "new");
    await expect(page.locator("#root > .landing")).toHaveCSS("display", "none");
    await page.clock.runFor(2_100);
    await expect(page.locator("html")).toHaveAttribute("data-boot", "old");
    await expect(page.locator("#root > .landing h1")).toBeVisible();
  });

  test("what is on screen at load is fully drawn and counted as painted before the preview script arrives", async ({
    page
  }) => {
    await page.addInitScript(() => {
      window.__largest = [];
      new PerformanceObserver((list) => window.__largest.push(...list.getEntries())).observe({
        type: "largest-contentful-paint",
        buffered: true
      });
    });
    const release = await holdScript(page, "**/new-look-site.js");
    await page.goto("/pricing?look=new", { waitUntil: "commit" });
    await expect(page.locator("main h1")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__largest.length)).toBeGreaterThan(0);
    const faded = await page.evaluate(() =>
      [...document.querySelectorAll("main.hero-light > *, main.hero-light .enter")]
        .filter((node) => node.getBoundingClientRect().top < window.innerHeight)
        .filter((node) => getComputedStyle(node).animationName !== "none" || Number(getComputedStyle(node).opacity) < 1)
        .map((node) => node.className)
    );
    expect(faded).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.classList.contains("nl-ready"))).toBe(false);
    release();
    await expect(page.locator("html")).toHaveClass(/nl-ready/);
  });

  test("sections below the fold are drawn at full strength once the preview script has run", async ({ page }) => {
    await page.goto("/pricing?look=new");
    await expect(page.locator("html")).toHaveClass(/nl-ready/);
    const below = await page.evaluate(() =>
      [...document.querySelectorAll("main.hero-light > :is(section, .band, .grid, .panel)")]
        .filter((node) => node.getBoundingClientRect().top >= window.innerHeight)
        .map((node) => `${getComputedStyle(node).animationName} ${getComputedStyle(node).opacity}`)
    );
    expect(below.length).toBeGreaterThan(0);
    expect(below.filter((style) => style !== "none 1")).toEqual([]);
  });

  for (const [path, width] of [
    ["/glossary", 820],
    ["/integrations", 1440],
    ["/checks", 1024]
  ]) {
    test(`the filter box on ${path} keeps its place before the preview script wires it up`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(() => {
        window.__shifts = [];
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shifts.push(entry);
        }).observe({ type: "layout-shift", buffered: true });
      });
      const release = await holdScript(page, "**/new-look-site.js");
      await page.goto(`${path}?look=new`, { waitUntil: "commit" });
      const filter = page.locator("main .list-filter").first();
      await expect(filter).toHaveCSS("visibility", "hidden");
      await page.waitForFunction(() => document.readyState !== "loading");
      const before = await page.locator("main > :last-child").boundingBox();
      /** Only shifts from here on are the script's: a half-parsed header can move while the HTML is still arriving. */
      const released = await page.evaluate(() => new Event("released").timeStamp);
      release();
      await expect(filter).toHaveClass(/is-wired/);
      await expect(filter.locator("input")).toBeVisible();
      const after = await page.locator("main > :last-child").boundingBox();
      expect(after.y).toBe(before.y);
      const moved = await page.evaluate(
        (from) => window.__shifts.filter((entry) => entry.startTime >= from).map((entry) => entry.value),
        released
      );
      expect(moved).toEqual([]);
    });
  }
});
