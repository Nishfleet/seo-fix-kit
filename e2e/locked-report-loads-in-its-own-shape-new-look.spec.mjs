import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} tag @returns {Promise<string>} the report of a
 * free account while locked reports are on */
async function lockedReport(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  return id;
}

/** @param {import("@playwright/test").Page} page @param {string} id */
async function hold(page, id) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(`**/api/reports/${id}`, async (route) => {
    await held;
    await route.fallback();
  });
  return async () => {
    release();
    await page.unrouteAll({ behavior: "wait" });
  };
}

/** @param {import("@playwright/test").Locator} scope */
const boxes = async (scope) => {
  const box = (/** @type {string} */ selector) =>
    scope.locator(selector).evaluate((node) => {
      const { top, left, width, height } = node.getBoundingClientRect();
      return { top: top + window.scrollY, left, width, height };
    });
  return { head: await box(".report-header"), score: await box(".rnl-hero"), unlock: await box(".nl-side > .nl-card") };
};

/** @param {number} a @param {number} b */
const near = (a, b) => Math.abs(a - b) <= 2;

/** @param {Awaited<ReturnType<typeof boxes>>} held @param {Awaited<ReturnType<typeof boxes>>} drawn
 * @param {number} width */
function expectSameLayout(held, drawn, width) {
  expect.soft(near(held.head.height, drawn.head.height), `header height at ${width}`).toBe(true);
  expect.soft(near(held.score.top, drawn.score.top), `score card top at ${width}`).toBe(true);
  for (const card of /** @type {const} */ (["score", "unlock"])) {
    expect.soft(near(held[card].left, drawn[card].left), `${card} card left at ${width}`).toBe(true);
    expect.soft(near(held[card].width, drawn[card].width), `${card} card width at ${width}`).toBe(true);
  }
}

test("a locked report loads as its problem table and unlock card, on a first visit and after", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const id = await lockedReport(page, request, testInfo, "locked-shape");
  const table = page.getByRole("table", { name: "Problems found, locked until you unlock the fixes" });
  const loading = page.getByRole("status", { name: "Loading report" });
  for (const width of isMobile ? [320, 390] : [721, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/robots.txt");
    await page.evaluate(() => localStorage.clear());
    const releaseFirst = await hold(page, id);
    await page.goto(`/beta/reports/${id}?look=new`);
    await expect(loading.locator(".rnl-teaser-table")).toBeVisible();
    await expect(loading.locator(".nl-skel-tabs")).toHaveCount(0);
    const first = await boxes(loading);
    await releaseFirst();
    await expect(table).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = await boxes(page.locator(".rnl-teaser"));
    expectSameLayout(first, drawn, width);

    const releaseAgain = await hold(page, id);
    await page.goto(`/beta/reports/${id}?look=new`);
    await expect(loading.locator(".rnl-teaser-table")).toBeVisible();
    const again = await boxes(loading);
    expectSameLayout(again, drawn, width);
    expect.soft(near(again.score.height, drawn.score.height), `score card height at ${width}`).toBe(true);
    expect.soft(near(again.unlock.top, drawn.unlock.top), `unlock card top at ${width}`).toBe(true);
    await releaseAgain();
    await expect(loading).toHaveCount(0);
  }
});

test("a locked report opened at #repair loads as the locked report it is", async ({ page, request }, testInfo) => {
  const id = await lockedReport(page, request, testInfo, "locked-shape-view");
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByRole("table", { name: "Problems found, locked until you unlock the fixes" })).toBeVisible();
  await page.goto("/robots.txt");
  const release = await hold(page, id);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const loading = page.getByRole("status", { name: "Loading Repair board" });
  await expect(loading.locator(".rnl-teaser-table")).toBeVisible();
  await expect(loading.locator(".nl-skel-board")).toHaveCount(0);
  await release();
  await expect(loading).toHaveCount(0);
});
