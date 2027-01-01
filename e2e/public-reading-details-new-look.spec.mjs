import { expect, test } from "./fixtures.mjs";

const open = async (browser, baseURL, path, width = 1440, height = 900) => {
  const context = await browser.newContext({ baseURL, viewport: { width, height } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
};

test.skip(({ isMobile }) => isMobile, "the widths are set here, so one project is enough");

for (const width of [390, 320]) {
  test(`at ${width}px the header checker sets every value in the code face, keeps header names whole and counts its tips`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await open(browser, baseURL, "/tools/http-header-checker", width, 800);
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({
        json: {
          url: "https://shop.example/",
          finalUrl: "https://shop.example/",
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "content-encoding": "gzip",
            "last-modified": "Fri, 04 Dec 2026 10:00:00 GMT",
            server: "cloudflare"
          }
        }
      })
    );
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const output = page.locator("[data-tool-output]");
    await expect(output.locator(".tool-status")).toHaveText("3 tips");
    await expect(output.locator(".note-info")).toHaveCount(3);
    const values = await output
      .locator(".tool-stats dd")
      .evaluateAll((nodes) =>
        nodes.map((node) => `${getComputedStyle(node).fontFamily} ${getComputedStyle(node).fontSize}`)
      );
    expect(values.length).toBeGreaterThan(3);
    expect(new Set(values).size).toBe(1);
    expect(values[0]).toMatch(/mono/i);
    const lines = await output.locator(".tool-stats dt").evaluateAll((nodes) =>
      nodes.map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [node.textContent, new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size];
      })
    );
    expect(lines.filter(([, count]) => count !== 1)).toEqual([]);
    await context.close();
  });
}

for (const width of [1440, 390]) {
  test(`at ${width}px an integration page names each setup step in its picture and states the free plan once`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await open(browser, baseURL, "/integrations/microsoft-clarity", width);
    const steps = page.locator("main [data-hero-art] .art-steps > span");
    await expect(steps).toHaveText(["1Token", "2Pages tab", "3Connect"]);
    for (const step of await steps.all()) await expect(step).toBeVisible();
    const text = await page.locator("main").innerText();
    expect(text.match(/Free with any account/g)).toHaveLength(1);
    await expect(page.locator("main .growth-note").first()).toHaveText("Clarity is free too.");
    await context.close();
  });
}

test("the card listing what an integration does fills its tinted band beside the heading", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await open(browser, baseURL, "/integrations/microsoft-clarity");
  await expect(page.locator("main .growth-section").first()).toHaveAttribute("data-band", "well");
  await expect(page.locator("main [data-band]")).toHaveCount(1);
  const band = await page.locator("main .growth-section").first().boundingBox();
  const card = await page.locator("main .growth-section").first().locator(".check-list").boundingBox();
  const heading = await page.locator("main .growth-section").first().locator("h2").boundingBox();
  expect(heading.x + heading.width).toBeLessThan(card.x);
  expect(band.x + band.width - (card.x + card.width)).toBeLessThanOrEqual(48);
  await context.close();
});

test("arriving at an API endpoint opens its group so the marked entry in the side list is visible", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await open(browser, baseURL, "/docs/api#getAudit");
  const nav = page.getByRole("navigation", { name: "API sections" });
  const marked = nav.locator("a[aria-current]");
  await expect(marked).toHaveAttribute("href", "#getAudit");
  await expect(marked).toBeInViewport();
  await expect(nav.locator("details[data-filter-group][open]")).toHaveCount(1);
  await page.evaluate(() => (window.location.hash = "#createSiteNote"));
  await expect(nav.locator('a[href="#createSiteNote"]')).toBeInViewport();
  await expect(nav.locator("details[data-filter-group][open]")).toHaveCount(1);
  await context.close();
});

for (const width of [1440, 820]) {
  test(`at ${width}px the security page's headers card is as wide as its column and fact titles are no smaller than their text`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await open(browser, baseURL, "/security", width);
    const card = await page.locator("main .hero-art.art-is-headers").boundingBox();
    const facts = await page.locator("main .at-a-glance").boundingBox();
    expect(Math.abs(card.width - facts.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(card.x - facts.x)).toBeLessThanOrEqual(1);
    const sizes = await page
      .locator("main .at-a-glance > .panel")
      .evaluateAll((panels) =>
        panels.map((panel) => [
          parseFloat(getComputedStyle(panel.querySelector("strong")).fontSize),
          parseFloat(getComputedStyle(panel.querySelector("p")).fontSize)
        ])
      );
    expect(sizes).toHaveLength(3);
    expect(sizes.filter(([title, body]) => title < body)).toEqual([]);
    await context.close();
  });
}

for (const path of ["/pricing", "/agencies"]) {
  test(`FAQ answers on ${path} read at 17px in the page's ink`, async ({ browser, baseURL }) => {
    const { context, page } = await open(browser, baseURL, path);
    const styles = await page
      .locator("main .faq details > p")
      .evaluateAll((nodes) =>
        nodes.map((node) => `${getComputedStyle(node).fontSize} ${getComputedStyle(node).color}`)
      );
    expect(styles.length).toBeGreaterThan(3);
    expect(new Set(styles)).toEqual(new Set(["17px rgb(26, 43, 66)"]));
    await context.close();
  });
}

const SHORT_DATE = /\d{1,2} (Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)(?![a-z])|\b20\d\d-\d\d-\d\d\b/;

for (const [path, date] of [
  ["/", "7 December"],
  ["/demo", "3 November 2026"],
  ["/shopify-seo-audit", "12 November 2026"],
  ["/proof", "20 June 2026"],
  ["/agencies", "18 December"],
  ["/changelog", "December"],
  ["/status", /\d{1,2} [A-Z][a-z]{2,8} 20\d\d/]
]) {
  test(`dates on ${path} spell the month out`, async ({ browser, baseURL }) => {
    const { context, page } = await open(browser, baseURL, path);
    await expect(page.locator("body")).toContainText(date);
    const text = await page.locator("body").evaluate((body) => {
      body.querySelectorAll("details").forEach((fold) => (fold.open = true));
      const labels = [...body.querySelectorAll("[aria-label]")].map((node) => node.getAttribute("aria-label"));
      return [body.textContent, ...labels].join("\n");
    });
    expect(text.match(SHORT_DATE)?.[0]).toBeUndefined();
    await context.close();
  });
}
