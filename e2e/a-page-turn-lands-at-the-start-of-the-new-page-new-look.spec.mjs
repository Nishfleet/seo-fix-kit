import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { expectAtListStart, listStart } from "./support/list-start.mjs";

const ROWS = 55;
const LISTS = [
  { name: "a site’s Pages", path: "/beta/sites/paged.example#pages", seed: "pages" },
  { name: "the Reports list", path: "/beta/reports", seed: "reports" },
  { name: "one site’s reports", path: "/beta/sites/paged.example#reports", seed: "site-reports" },
  { name: "the Sites list", path: "/beta/sites", seed: "sites", rows: 40 },
  { name: "the Clients list", path: "/beta/agency", seed: "clients" },
  {
    name: "a report’s Pages tab",
    path: "/beta/reports",
    seed: "report-pages",
    range: ".page-table-footer > span:first-child",
    first: /^1–25 of/,
    second: /^26–50 of/,
    rows: 55,
    row: "[role=row]:not(.page-table-head), article",
    head: "[role=columnheader]"
  }
];

/** @param {import("@playwright/test").Page} page gives the site's latest report enough pages for three pages of them */
async function manyPages(page) {
  await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    (body.report ?? body).pageSummaries = Array.from({ length: ROWS }, (_, index) => ({
      url: `https://paged.example/page-${String(index).padStart(2, "0")}`,
      path: `/page-${String(index).padStart(2, "0")}`,
      score: 60,
      critical: 0,
      warnings: 1,
      notices: 0
    }));
    await route.fulfill({ response, json: body });
  });
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {(typeof LISTS)[number]} list */
async function openList(page, request, testInfo, list) {
  const email = uniqueEmail(testInfo, `turn-${list.seed}`);
  await signIn(page, request, email, { look: "new" });
  if (list.seed === "clients")
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const rows = list.rows ?? ROWS;
  const count = list.seed === "pages" || list.seed === "report-pages" ? 1 : rows;
  for (let index = 0; index < count; index += 1) {
    const host = `site${index}.example`;
    if (list.seed === "sites" || list.seed === "pages")
      await request.post("/__e2e/site", {
        data: { ownerEmail: email, host: list.seed === "pages" ? "paged.example" : host }
      });
    if (list.seed !== "sites")
      await request.post("/__e2e/reports", {
        data: {
          ownerEmail: email,
          daysAgo: index,
          reportUrl:
            list.seed === "site-reports" || list.seed === "pages" ? "https://paged.example/" : `https://${host}/`
        }
      });
  }
  if (list.seed === "pages" || list.seed === "report-pages") await manyPages(page);
  if (list.seed === "report-pages") {
    const { reports } = await (await page.request.get("/api/reports")).json();
    await page.goto(`/beta/reports/${reports[0].id}#pages`);
  } else await page.goto(list.path);
  await expect(page.locator(list.range ?? ".rl-range")).toContainText(`of ${rows}`);
}

/** @param {import("@playwright/test").Page} page the list's block, from its search box where it has one, lands just
 *   under the top bar, so nothing above it is left showing in part */
async function expectBlockUnderTopBar(page) {
  const search = page.locator(".rl-search").filter({ visible: true });
  const block = (await search.count()) ? search : listStart(page);
  const top = await block.evaluate((node) => node.getBoundingClientRect().top);
  expect(top, "the block starts below the top bar").toBeGreaterThanOrEqual(60);
  expect(top, "the block starts right under the top bar").toBeLessThanOrEqual(72);
}

for (const list of LISTS) {
  test(`Next and Previous at the foot of ${list.name} land at the start of the new page`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    await openList(page, request, testInfo, list);
    const range = page.locator(list.range ?? ".rl-range");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await next.click();
    await expect(range).toContainText(list.second ?? /^26 – /);
    await expectAtListStart(page, list.row);
    await expectBlockUnderTopBar(page);
    await expect(listStart(page), "a pressed pointer leaves no ring").toHaveCSS("outline-style", "none");
    const head = listStart(page).locator(list.head ?? "thead");
    if (!list.head || page.viewportSize().width > 720) await expect(head.first()).toBeInViewport();
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(range).toContainText(list.first ?? /^1 – 25/);
    await expectAtListStart(page, list.row);
  });
}

test("a page turned from the keyboard moves focus to the new page, and Next is still there to turn again", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  await openList(page, request, testInfo, LISTS[0]);
  const range = page.locator(".rl-range");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(range).toContainText(/^26 – 50/);
  await expectAtListStart(page);
  await expect(listStart(page)).toBeFocused();
  await expect(listStart(page), "a turn from the keyboard shows where focus went").toHaveCSS("outline-style", "solid");
  const onNext = () => next.evaluate((node) => node === document.activeElement);
  for (let presses = 0; presses < 80 && !(await onNext()); presses += 1) await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(range).toContainText(/^51 – 55/);
  await expectAtListStart(page);
});

test("a page turn leaves the page and the focus alone when the list already starts on screen", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  await openList(page, request, testInfo, LISTS[0]);
  await page.setViewportSize({ width: page.viewportSize().width, height: 4000 });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.focus();
  const before = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  await expect(page.locator(".rl-range")).toContainText(/^26 – 50/);
  await expect(next).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});
