import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport } from "./support/report-session.mjs";

test("History labels the whole score range, draws the score line in the data ink over a soft wash like Home, and uses en dashes", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-history");
  let id = "";
  for (const [index, score] of [61, 60, 59, 58, 53].entries()) {
    id = await seed(request, {
      ownerEmail: email,
      score,
      daysAgo: (4 - index) * 7,
      reportUrl: "https://orbitbikes.example/"
    });
  }
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("tab", { name: /^History/ }).click();
  const history = page.locator(".rnl-history");
  await expect(history.locator(".nl-chart-line")).toBeVisible();
  const labels = (await history.locator(".nl-chart-grid span").allInnerTexts()).map(Number);
  expect(Math.max(...labels)).toBeGreaterThanOrEqual(61);
  expect(Math.min(...labels)).toBeLessThanOrEqual(53);
  const [stroke, dataInk, wash] = await history.locator(".nl-chart-line").evaluate((line) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--data-line)";
    line.closest(".rnl-history")?.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    const area = line.parentElement?.querySelector(".nl-chart-area");
    return [getComputedStyle(line).stroke, color, area ? getComputedStyle(area).fill : "none"];
  });
  expect(stroke, "the score line is the data ink, not the good green, so a falling score never reads as good").toBe(
    dataInk
  );
  expect(wash).not.toBe("none");
  await expect(history.locator("table.rnl-checks")).not.toContainText("—");
});

test("the report and site legends use the same keys and show Fixed only when a page was fixed", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-legend");
  const keys = (await page.locator(".rnl-bands .nl-map-key-list li").allInnerTexts()).map((text) =>
    text.replace(/\s*[\d,]+$/, "").trim()
  );
  expect(keys).toEqual(["Critical", "Warning", "Notices only", "No problems"]);
  const other = page.locator(".rnl-band-name", { hasText: /^Other$/ });
  const path = page.locator(".rnl-band-name", { hasText: /^\// }).first();
  const font = (locator) => locator.evaluate((element) => getComputedStyle(element).fontFamily);
  if (await other.count()) expect(await font(other.first())).not.toBe(await font(path));

  await page.goto("/beta/sites/orbitbikes.example?look=new");
  const legend = page.locator(".crawl-map .nl-map-key-list li");
  await expect(legend.first()).toBeVisible();
  const siteKeys = (await legend.allInnerTexts()).map((text) => text.replace(/\s*[\d,]+$/, "").trim());
  const fixed = await page.locator(".crawl-map-squares .crawl-map-square.fixed").count();
  expect(siteKeys).toEqual(
    fixed > 0
      ? ["Critical", "Warning", "Notices only", "Fixed", "No problems"]
      : ["Critical", "Warning", "Notices only", "No problems"]
  );
  await expect(page.locator(".crawl-map .nl-map-key-list")).not.toContainText(/Fixed\s+0\b/);
});

test("the side cards end level with the score card on a wide screen", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "the side cards stack under the score card on a phone");
  await busyReport(page, request, testInfo, "r4-heights");
  const bottoms = await page.evaluate(() =>
    [".report-layout > .nl-cols > .nl-cols-main", ".report-layout > .nl-cols > .nl-side"].map((selector) =>
      Math.round(document.querySelector(selector).getBoundingClientRect().bottom)
    )
  );
  expect(Math.abs(bottoms[0] - bottoms[1])).toBeLessThan(2);
});

test("the areas card keeps its own height instead of a half-empty card", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the side cards stack under the score card on a phone");
  const email = await signIn(page, request, testInfo, "r5-areas");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-areas")).toBeVisible();
  await expect(page.locator(".rnl-offer")).toHaveCount(0);
  const blank = await page.evaluate(() => {
    const card = document.querySelector(".rnl-areas").closest(".nl-card");
    const last = card.lastElementChild.getBoundingClientRect().bottom;
    return card.getBoundingClientRect().bottom - last;
  });
  expect(blank).toBeLessThan(48);
});
