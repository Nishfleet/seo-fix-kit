import { expect, test } from "./fixtures.mjs";

const openReference = async (page, hash = "") => {
  await page.goto("/?look=new");
  await page.goto(`/docs/api${hash}`);
  await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
  await expect(page.locator("main .side-api .list-filter")).toHaveClass(/is-wired/);
};

test.describe("API reference on a wide screen in the new look", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("an endpoint's second description paragraph reads at the size and line height of its first", async ({
    page
  }) => {
    await openReference(page);
    const styles = await page.evaluate(() => {
      const style = (selector) => [
        ...new Set(
          [...document.querySelectorAll(selector)].map((node) => {
            const { fontSize, lineHeight } = getComputedStyle(node);
            return `${fontSize}/${lineHeight}`;
          })
        )
      ];
      return { first: style("main .api-op > p"), second: style("main .api-more > p:not(.api-sdk)") };
    });
    expect(styles.first).toHaveLength(1);
    expect(styles.second).toEqual(styles.first);
  });

  test("scrolling the whole reference keeps the endpoint list still and marks the group being read", async ({
    page
  }) => {
    await openReference(page);
    await page.evaluate(() => {
      window.shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifts.push(entry.value);
      }).observe({ type: "layout-shift", buffered: true });
    });
    const nav = page.locator("main .side-api");
    const navHeight = await nav.evaluate((node) => node.scrollHeight);
    await page.evaluate(async () => {
      const frame = () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)));
      for (const section of document.querySelectorAll("main section[id^='tag-']")) {
        const top = section.getBoundingClientRect().top + window.scrollY;
        for (const y of [top - 200, top + 100, top + section.offsetHeight / 2]) {
          window.scrollTo(0, y);
          await frame();
        }
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      await frame();
    });
    const total = await page.evaluate(() => window.shifts.reduce((sum, value) => sum + value, 0));
    expect(total).toBeLessThan(0.01);
    await expect(nav.locator("details[data-filter-group][open]")).toHaveCount(0);
    expect(await nav.evaluate((node) => node.scrollHeight)).toBe(navHeight);
    await expect(nav.locator("details[data-current]")).toHaveCount(1);
    await expect(nav.locator("details[data-current]")).toHaveAttribute(
      "data-group",
      (await page.locator("main section[id^='tag-']").last().getAttribute("id")) ?? ""
    );
  });

  test("a group opened by hand in the endpoint list stays open while you scroll past it", async ({ page }) => {
    await openReference(page);
    const nav = page.locator("main .side-api");
    const sites = nav.locator("details[data-group='tag-sites']");
    await sites.locator("> summary").click();
    await expect(sites).toHaveAttribute("open", "");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(nav.locator("details[data-current]")).toHaveAttribute("data-group", /^(?!tag-sites$)/);
    await expect(sites).toHaveAttribute("open", "");
  });

  test("each endpoint shows its response example under its request beside the text, with no toggle", async ({
    page
  }) => {
    await openReference(page);
    const responses = page.locator("main article.api-op details.api-response");
    expect(await responses.count()).toBeGreaterThan(100);
    const first = page.locator("main article.api-op").first();
    await expect(first.locator("pre.api-code").first()).toBeVisible();
    await expect(first.locator("details.api-response > summary")).toBeHidden();
    await expect(first.locator(".api-response-title")).toHaveText(/^Response \d{3}$/);
    await expect(first.locator("details.api-response pre.api-code")).toBeVisible();
    await expect(first.locator("details.api-response pre.api-code")).toContainText('"ok"');
  });

  test("an endpoint link from the endpoint list or the address lands on that endpoint", async ({ page }) => {
    await openReference(page);
    const nav = page.locator("main .side-api");
    const shopping = nav.locator("details[data-filter-group]").last();
    await shopping.locator("> summary").click();
    const link = shopping.locator("a").last();
    const target = await link.getAttribute("href");
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    await expect(page.locator(`${target} h3`)).toBeInViewport();

    await openReference(page, "#createAudit");
    await expect(page.locator("#createAudit h3")).toBeInViewport();
  });
});

test.describe("API reference on a phone in the new look", () => {
  test.use({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });

  test("the chat button shows only where it fits in the margin, clear of the code column", async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "sets its own window size");
    const toggle = page.locator("#sfk-chat .sfk-chat-toggle");
    for (const width of [1260, 1440, 1480, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/docs/api?look=new");
      await expect(page.locator("#sfk-chat")).toBeAttached();
      if (width < 1480) {
        await expect(toggle, `${width}px wide`).toBeHidden();
        continue;
      }
      await expect(toggle).toBeVisible();
      const left = (await toggle.boundingBox()).x;
      const right = await page
        .locator("main article.api-op")
        .evaluateAll((items) => Math.max(...items.map((item) => item.getBoundingClientRect().right)));
      expect(right, `${width}px wide`).toBeLessThanOrEqual(left);
    }
  });

  test("method labels and code read at a legible size without widening the page", async ({ page }) => {
    await openReference(page);
    await page.evaluate(() => document.querySelectorAll("main details").forEach((node) => (node.open = true)));
    const sizes = await page.evaluate(() => ({
      badge: Math.min(
        ...[...document.querySelectorAll("main .side-api li a > span, main .api-method")].map((node) =>
          parseFloat(getComputedStyle(node).fontSize)
        )
      ),
      code: Math.min(
        ...[...document.querySelectorAll("main pre.api-code code")].map((node) =>
          parseFloat(getComputedStyle(node).fontSize)
        )
      ),
      overflow: document.documentElement.scrollWidth - window.innerWidth
    }));
    expect(sizes.badge).toBeGreaterThanOrEqual(12);
    expect(sizes.code).toBeGreaterThanOrEqual(12.5);
    expect(sizes.overflow).toBeLessThanOrEqual(0);
  });
});
