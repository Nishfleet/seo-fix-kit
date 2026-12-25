import { expect, test } from "./fixtures.mjs";
import { signIn, seed } from "./support/report-session.mjs";
import { shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

/** @param {import("@playwright/test").Page} page
 * @param {(items: any[]) => any[]} trim the queue rows the board gets back
 * @returns {Promise<() => () => void>} holds every later queue request until the function it returns is called */
async function serveQueue(page, trim) {
  let held = Promise.resolve();
  await page.route(/\/api\/reports\/[^/]+\/repair-queue$/, async (route) => {
    await held;
    const response = await route.fetch();
    const payload = await response.json();
    await route.fulfill({ response, json: { ...payload, items: trim(payload.items || []) } });
  });
  return () => {
    let release = () => {};
    held = new Promise((resolve) => (release = resolve));
    return release;
  };
}

/** @param {import("@playwright/test").Page} page */
const scrollTeammatesIntoView = (page) =>
  page.evaluate(() => {
    const card = /** @type {HTMLElement} */ (document.querySelector(".team-member-card"));
    window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - window.innerHeight * 0.6);
  });

for (const [queue, trim] of /** @type {const} */ ([
  ["more than a page of fixes", (items) => items],
  ["fewer fixes than the report lists", (items) => items.slice(0, 5)]
])) {
  test(`a reload restored mid-board keeps the Teammates card still when the queue holds ${queue}`, async ({
    page,
    request
  }, testInfo) => {
    await watchLayoutShifts(page);
    const email = await signIn(page, request, testInfo, "board-reload-still");
    const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
    await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
    const holdQueue = await serveQueue(page, trim);
    const card = page.locator(".team-member-card");
    await page.goto(`/beta/reports/${id}?look=new#repair`);
    await expect(
      page.locator(".team-repair-panel .issue-board-row:not(.issue-board-row-loading)").first()
    ).toBeVisible();

    const release = holdQueue();
    await page.reload();
    await expect(page.locator(".issue-board-loading")).toBeVisible();
    await expect(page.locator("#report-panel-repair .repair-proposal-panel")).toBeVisible();
    await scrollTeammatesIntoView(page);
    await expect(card).toBeInViewport();
    const before = await card.evaluate((element) => element.getBoundingClientRect().top);
    await startCounting(page);
    release();
    await expect(
      page.locator(".team-repair-panel .issue-board-row:not(.issue-board-row-loading)").first()
    ).toBeVisible();
    expect(await shiftSinceStart(page), "nothing on screen moves when the queue replaces its loading shape").toBe(0);
    expect(await card.evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(before, 0);
  });
}

test("the first load of a board with more than a page of fixes holds room for Show more while it loads", async ({
  page,
  request
}, testInfo) => {
  await watchLayoutShifts(page);
  const email = await signIn(page, request, testInfo, "board-first-load-still");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  const release = (await serveQueue(page, (items) => items))();
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  await expect(page.locator(".issue-board-loading")).toBeVisible();
  await expect(page.locator("#report-panel-repair .repair-proposal-panel")).toBeVisible();
  await scrollTeammatesIntoView(page);
  await startCounting(page);
  release();
  await expect(page.locator(".team-repair-panel .issue-board-show-more")).toBeVisible();
  expect(await shiftSinceStart(page), "the Show more row was already held open").toBe(0);
});
