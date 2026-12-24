import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 * @param {Array<{ score: number, drop?: string[] }>} checks one report a week apart, the last yesterday; a check
 * with `drop` uses the busy fixture without those problems.
 */
async function seedSite(request, email, host, checks) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, check] of checks.entries()) {
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score: check.score,
        daysAgo: (checks.length - 1 - index) * 7 + 1,
        reportUrl: `https://${host}/`,
        ...(check.drop ? { busy: true, busyDrop: Object.fromEntries(check.drop.map((title) => [title, 9999])) } : {})
      }
    });
  }
}

const PRICE = "Product schema has no price";
const CRUMBS = "Breadcrumb schema is invalid";
const NOINDEX = "Blog posts marked noindex by mistake";

test("Home counts To fix and its change in problems, ranks Fix next by points across every site, and keeps rows at the list pitch", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "one-unit");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await seedSite(request, email, "orbit.example", [
    { score: 61 },
    { score: 60, drop: [PRICE, CRUMBS] },
    { score: 55, drop: [CRUMBS] }
  ]);
  await seedSite(request, email, "fern.example", [
    { score: 66 },
    { score: 68, drop: [NOINDEX] },
    {
      score: 70,
      drop: [NOINDEX, "Canonical tag points to the staging site", "Hero image is lazy-loaded, so it paints late"]
    }
  ]);
  await seedSite(request, email, "lumen.example", [{ score: 72 }]);

  await page.goto("/beta");
  const toFix = page.locator(".nl-figure", { hasText: "To fix" });
  await expect(toFix.locator(".nl-figure-value")).toContainText(/^\d+/);
  await expect(toFix.locator(".nl-figure-change")).toHaveText("−1");
  await expect(toFix.locator(".nl-figure-change")).not.toHaveClass(/nl-bad/);

  const since = page.locator(".nl-card", { has: page.getByRole("heading", { name: "Since the last check" }) });
  await expect(since.locator("li", { hasText: "orbit.example" })).toContainText("1 more problem to fix");
  await expect(since.locator("li", { hasText: "fern.example" })).toContainText("2 fewer problems to fix");
  await expect(since).not.toContainText(/\d{2,} (new|fixed)/);

  const first = page.locator(".nl-home-fixes li").first();
  await expect(first).toContainText("Missing meta description");
  await expect(first).toContainText("3 sites");
  await expect(first.locator(".nl-home-gain")).toContainText("up to +16");
  const gains = await page
    .locator(".nl-home-fixes .nl-home-gain")
    .evaluateAll((nodes) => nodes.map((node) => Number(node.firstChild?.textContent?.match(/\d+/)?.[0] || 0)));
  expect(gains).toEqual([...gains].sort((a, b) => b - a));

  const chart = page.locator(".nl-home-focal .nl-chart");
  await expect(chart.locator(".nl-chart-grid")).toHaveCount(0);
  await expect(chart.locator(".nl-chart-extreme")).toHaveCount(2);
  await chart.locator(".nl-chart-plot").focus();
  await expect(chart.locator(".nl-chart-tip")).toBeVisible();
  await expect(chart.locator(".nl-chart-extreme")).toHaveCount(0);

  if (!isMobile) {
    const heights = await page
      .locator(".nl-home-focal .nl-band-row")
      .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
    expect(heights.length).toBe(3);
    for (const height of heights) expect(height).toBe(44);
  }
});

test("a site with two checks says the trend rule in one line, with no empty chart box and a full Fix next", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "two-checks");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "pair.example", [{ score: 50 }, { score: 52 }]);

  await page.goto("/beta");
  await expect(page.locator(".nl-home-onecheck")).toHaveText(
    "Two checks so far. The trend line shows from the third check."
  );

  await page.goto("/beta/sites/pair.example");
  const card = page.locator(".nl-site-overview .nl-site-notrend .nl-card");
  await expect(card.locator(".nl-trend-wait")).toHaveText(
    "Two checks so far. The trend line shows from the third check."
  );
  await expect(card.locator(".nl-chart")).toHaveCount(0);
  const blank = await card.evaluate((el) => {
    const inner = el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).paddingBottom);
    const last = Math.max(...[...el.children].map((child) => child.getBoundingClientRect().bottom));
    return inner - last;
  });
  expect(blank, "the card ends where its content ends").toBeLessThan(isMobile ? 24 : 16);
  const toFix = Number(await page.getByTestId("site-to-fix").textContent());
  await expect(page.locator(".nl-site-fixes li")).toHaveCount(Math.min(5, toFix));
  const known = await page
    .locator(".nl-site-fixes .nl-home-gain")
    .evaluateAll((gains) => gains.map((gain) => !gain.classList.contains("nl-zero")));
  expect(known, "fixes with a known gain come first").toEqual([...known].sort((a, b) => Number(b) - Number(a)));
});

test("before a trend line, a site's score card lists each check with its score and change, newest first", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "check-rows");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "rows.example", [{ score: 50 }, { score: 52 }]);
  await page.goto("/beta/sites/rows.example");
  const card = page.locator(".nl-site-overview .nl-site-notrend .nl-card");
  const table = card.getByRole("table", { name: "Score at each check" });
  await expect(table.locator("thead th")).toHaveText(["Checked", "Score", "Change"]);
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator("td").nth(1)).toHaveText("52");
  await expect(rows.nth(0).locator("td").nth(2)).toHaveText("+2");
  await expect(rows.nth(1).locator("td").nth(1)).toHaveText("50");
  await expect(rows.nth(1).locator("td").nth(2)).toHaveText("–");
  if (isMobile) return;
  const spread = await card.evaluate((el) => {
    const inner = el.getBoundingClientRect().width;
    const tableWidth = el.querySelector(".nl-site-checks").getBoundingClientRect().width;
    return tableWidth / inner;
  });
  expect(spread, "the checks use the card's width, so it is not half blank").toBeGreaterThan(0.8);
});

test("a first check on Home states the same trend rule as the site page", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "first-rule");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "solo.example", [{ score: 72 }]);

  await page.goto("/beta");
  await expect(page.locator(".nl-home-onecheck")).toHaveText(
    "One check so far. The trend line shows from the third check."
  );
});

test("the site chart's line paints above its scale lines, so a flat stretch on a scale line stays solid", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "solid-line");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "flat.example", [{ score: 60 }, { score: 60 }, { score: 60 }, { score: 55 }]);

  await page.goto("/beta/sites/flat.example");
  const plot = page.locator(".nl-site-overview .nl-chart-plot");
  await expect(plot.locator(".nl-chart-grid").first()).toBeAttached();
  const onTop = await plot.evaluate((node) => {
    const grids = /** @type {HTMLElement[]} */ ([...node.querySelectorAll(".nl-chart-grid")]);
    const line = node.querySelector("polyline.nl-chart-line");
    const sixty = grids.find((item) => item.textContent?.trim() === "60") || grids[0];
    for (const grid of grids) grid.style.pointerEvents = "auto";
    const box = sixty.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width * 0.2, box.top + 0.5);
    for (const grid of grids) grid.style.pointerEvents = "";
    return Boolean(hit && line && hit.closest("svg") === line.closest("svg"));
  });
  expect(onTop).toBe(true);
});
