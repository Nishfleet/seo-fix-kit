import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const LONG = "shop-number-one-with-a-really-long-name.international-outdoor-equipment-collective.example";
const NORMAL = "fernway-supply-store.example";

/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 * @param {number[]} scores one report per score, a week apart, the last one yesterday
 */
async function seedSite(request, email, host, scores) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, score] of scores.entries()) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo: (scores.length - 1 - index) * 7 + 1, reportUrl: `https://${host}/` }
    });
  }
}

/** @param {import("@playwright/test").Locator} inner @param {import("@playwright/test").Locator} outer */
async function overflow(inner, outer) {
  const [a, b] = await Promise.all([inner.boundingBox(), outer.boundingBox()]);
  return Math.round((a?.x || 0) + (a?.width || 0) - ((b?.x || 0) + (b?.width || 0)));
}

test("Home's site rows give the name the free width: a 28-character host is whole and a long host stays in its row", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  expect(NORMAL).toHaveLength(28);
  const email = uniqueEmail(testInfo, "free-width");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, NORMAL, [70, 72, 74]);
  await seedSite(request, email, LONG, [60, 62, 61]);
  await page.goto("/beta");

  const rows = page.locator(".nl-home-focal .nl-band-row");
  await expect(rows).toHaveCount(2);
  const normal = rows.filter({ hasText: NORMAL }).locator(".nl-host-cell");
  if (!isMobile) {
    expect(
      await normal.evaluate((node) => node.scrollWidth <= node.clientWidth),
      "a 28-character host is not cut at 1440"
    ).toBe(true);
    const trend = rows.first().locator(".nl-trend");
    await expect(trend).toBeVisible();
    const head = page.locator(".nl-home-rowhead > span").nth(1);
    const [trendBox, headBox] = await Promise.all([trend.boundingBox(), head.boundingBox()]);
    expect(Math.abs((trendBox?.x || 0) - (headBox?.x || 0)), "the sparkline sits under its column label").toBeLessThan(
      2
    );
  }
  const longRow = rows.filter({ hasText: LONG });
  const long = longRow.locator(".nl-host-cell");
  expect(await long.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  expect(await overflow(long, longRow), "the long host ends inside its row").toBeLessThanOrEqual(0);
});

test("Home's Fix next cuts a long host in its subline inside the card", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "fix-host");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, LONG, [60, 62]);
  await page.goto("/beta");

  const card = page.locator(".nl-card", { has: page.getByRole("heading", { name: "Fix next" }) });
  const hosts = card.locator(".nl-home-fix .nl-host-cell", { hasText: LONG });
  await expect(hosts.first()).toBeVisible();
  for (const host of await hosts.all()) {
    expect(await overflow(host, card), "the subline ends inside the card").toBeLessThan(0);
    expect(await host.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  }
});

test("the site page and the report draw one page-map key, the short card and Fix next stack with the map full width under them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "one-key");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, LONG, [60, 62]);

  await page.goto(`/beta/sites/${LONG}`);
  const map = page.locator(".crawl-map");
  await expect(map).toBeVisible();
  const siteKey = map.locator(".crawl-map-head .nl-map-key");
  await expect(siteKey.locator(".nl-map-key-scale")).toHaveText("1 page a square");
  const keyText = (key) =>
    key.locator(".nl-map-key-list li").evaluateAll((items) => items.map((item) => item.textContent.trim()));
  const siteEntries = await keyText(siteKey);
  for (const entry of siteEntries) expect(entry).toMatch(/^[A-Z][a-z ]+ [\d,]+$/);

  const fixNext = page.locator(".nl-card", { has: page.getByRole("heading", { name: "Fix next" }) });
  await expect(fixNext.locator(".spark-notes-details")).toHaveCount(0);
  const toFix = Number(await page.getByTestId("site-to-fix").textContent());
  await expect(fixNext.locator(".nl-site-fixes li")).toHaveCount(Math.min(5, toFix));

  if (!isMobile) {
    const score = page.locator(".nl-site-overview .nl-site-notrend .nl-card");
    const overview = page.locator(".nl-site-overview");
    const layout = async () => {
      const [scoreBox, mapBox, fixBox, overviewBox] = await Promise.all([
        score.boundingBox(),
        map.boundingBox(),
        fixNext.boundingBox(),
        overview.boundingBox()
      ]);
      const bottom = (box) => (box?.y || 0) + (box?.height || 0);
      return {
        fixUnderScore: Math.round((fixBox?.y || 0) - bottom(scoreBox)) <= 24,
        mapUnderFix: Math.round((mapBox?.y || 0) - bottom(fixBox)) <= 40,
        mapFullWidth: Math.abs((mapBox?.width || 0) - (overviewBox?.width || 0)) <= 1
      };
    };
    await expect
      .poll(layout, { message: "before a trend, the short card and Fix next stack full width with the map under them" })
      .toEqual({ fixUnderScore: true, mapUnderFix: true, mapFullWidth: true });
  }

  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true, reportUrl: `https://${LONG}/` } })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  const reportKey = page.locator(".rnl-bands .nl-map-key");
  await expect(reportKey.locator(".nl-map-key-scale")).toContainText("a square");
  const reportEntries = await keyText(reportKey);
  const names = (entries) => entries.map((entry) => entry.replace(/\s*[\d,]+$/, ""));
  expect(names(reportEntries)).toEqual(names(siteEntries));
  for (const entry of reportEntries) expect(entry).toMatch(/^[A-Z][a-z ]+ [\d,]+$/);
});

test("Home's first check moves the next section up under its short card, beside a taller Fix next", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "one column on a phone");
  const email = uniqueEmail(testInfo, "no-hole");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "firstshop.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 72, reportUrl: "https://firstshop.example/", busy: true }
  });
  await page.goto("/beta");
  const main = page.locator(".nl-home-focal");
  const next = page.locator(".nl-cols-after .heard-about");
  const side = page.locator(".nl-cols-flow > .nl-side");
  await expect(next).toBeVisible();
  const [mainBox, nextBox, sideBox] = await Promise.all([main.boundingBox(), next.boundingBox(), side.boundingBox()]);
  const bottom = (box) => (box?.y || 0) + (box?.height || 0);
  expect(bottom(sideBox), "Fix next is the taller column").toBeGreaterThan(bottom(mainBox) + 40);
  expect((nextBox?.y || 0) - bottom(mainBox), "no hole under the short card").toBeLessThanOrEqual(48);
  expect(nextBox?.y || 0).toBeLessThan(bottom(sideBox));
});
