import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 * @param {number[]} scores one report per score, a week apart, the last one yesterday
 * @param {Record<string, unknown>} [extra]
 */
async function seedSite(request, email, host, scores, extra = {}) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, score] of scores.entries()) {
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score,
        daysAgo: (scores.length - 1 - index) * 7 + 1,
        reportUrl: `https://${host}/`,
        ...extra
      }
    });
  }
}

test("a site's page map runs the full content width and takes its final size before its code arrives", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "one column on a phone");
  const email = uniqueEmail(testInfo, "map-width");
  let hold = false;
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  await page.route(/\/assets\/CrawlMap-[^/]+\.js$/, async (route) => {
    if (hold) await held;
    await route.continue();
  });
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "orbitbikes.example", [60, 61, 58, 53], { busy: true });

  hold = true;
  await page.goto("/beta/sites/orbitbikes.example");
  const placeholder = page.locator(".nl-map-placeholder");
  await expect(placeholder.locator(".crawl-map-label code").first()).toHaveText("/products");
  const overview = page.locator(".nl-site-overview");
  const box = async (locator) => {
    const found = await locator.boundingBox();
    return {
      y: Math.round(found?.y || 0),
      width: Math.round(found?.width || 0),
      height: Math.round(found?.height || 0)
    };
  };
  const before = await box(placeholder);
  const overviewBox = await box(overview);
  expect(before.width, "the stand-in already spans the content").toBe(overviewBox.width);

  release();
  const map = page.locator(".crawl-map:not(.nl-map-placeholder)");
  await expect(map.locator(".crawl-map-square").first()).toBeAttached();
  await expect(placeholder).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const after = await box(map);
        return {
          top: Math.abs(after.y - before.y) <= 2,
          height: Math.abs(after.height - before.height) <= 4,
          width: after.width === overviewBox.width
        };
      },
      { message: "the map lands exactly where its stand-in was, as wide as the content" }
    )
    .toEqual({ top: true, height: true, width: true });

  const fixNext = page.locator(".nl-card", { has: page.getByRole("heading", { name: "Fix next" }) });
  const [fixBox, mapBox] = await Promise.all([fixNext.boundingBox(), map.boundingBox()]);
  expect(mapBox?.y || 0, "the map sits under both columns").toBeGreaterThan((fixBox?.y || 0) + (fixBox?.height || 0));
});

test("a two-check site's Fix next shows points on every row and no trend notes, since no trend line is drawn", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "two-check-gains");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "pair-gains.example", [50, 52]);

  await page.goto("/beta/sites/pair-gains.example");
  const rows = page.locator(".nl-site-fixes li");
  await expect(rows).toHaveCount(5);
  for (const row of await rows.all())
    await expect(row.locator(".nl-home-gain")).toHaveText(/^\+(1 point|\d{2,} points|[2-9] points)$/);
  await expect(page.locator(".nl-site-fixes .nl-zero")).toHaveCount(0);
  await expect(page.locator(".nl-site-overview .nl-chart")).toHaveCount(0);
  await expect(page.locator(".nl-site-overview .spark-notes-details")).toHaveCount(0);
  await expect(page.getByText(/notes? on this trend/)).toHaveCount(0);
});

test("keyboard focus on a Sites row rings the whole row, not the host alone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the ring is checked once, on the desktop table");
  const email = uniqueEmail(testInfo, "sites-ring");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "ring-site.example", [70]);

  await page.goto("/beta/sites");
  const row = page.locator(".nl-sites-table tbody tr", { hasText: "ring-site.example" });
  const link = row.getByRole("link", { name: "ring-site.example" });
  await link.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  const shadow = (cell) => cell.evaluate((element) => getComputedStyle(element).boxShadow);
  await expect.poll(() => shadow(row.locator("td").first())).toContain("inset");
  await expect.poll(() => shadow(row.locator("td").last())).toContain("inset");
  expect(await link.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("none");
  const [rowBox, linkBox] = await Promise.all([row.boundingBox(), link.boundingBox()]);
  expect((rowBox?.width || 0) - (linkBox?.width || 0), "the ring spans more than the host").toBeGreaterThan(300);
});

test("at 1120px the Sites list gives the name the free width, so a 22-character host is whole", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a mid-width desktop layout");
  const host = "fernway-supply.example";
  expect(host).toHaveLength(22);
  const email = uniqueEmail(testInfo, "sites-mid");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, host, [70, 71, 72]);

  await page.setViewportSize({ width: 1120, height: 800 });
  await page.goto("/beta/sites");
  const name = page.locator(".nl-sites-table tbody .nl-host-cell", { hasText: host });
  await expect(name).toBeVisible();
  await expect
    .poll(() => name.evaluate((element) => element.scrollWidth - element.clientWidth), {
      message: "the host is not cut"
    })
    .toBeLessThanOrEqual(0);
  await expect(page.locator(".nl-sites-table thead th", { hasText: "Weekly check" })).toBeVisible();
});
