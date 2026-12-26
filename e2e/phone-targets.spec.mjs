import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} control @returns {Promise<boolean>} whether a press 19px above, below,
 * left and right of its middle still reaches it */
const takes40px = async (control) => {
  await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    return [
      [x, y - 19],
      [x, y + 19],
      [x - 19, y],
      [x + 19, y]
    ].every(([left, top]) => element.contains(document.elementFromPoint(left, top)));
  });
};

test("on a phone small controls take a press across 40px", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  await signIn(page, request, uniqueEmail(testInfo, "phone-targets"), { look: "new" });
  await page.goto("/beta/settings/security?look=new");
  await expect(page.getByRole("heading", { name: "Account activity" })).toBeVisible();
  expect(await takes40px(page.locator(".settings-panel .settings-hint > summary").first()), "?").toBe(true);
  expect(await takes40px(page.getByRole("button", { name: "Sign out here" })), "Sign out here").toBe(true);
  await page.goto("/beta/settings/notifications?look=new");
  expect(await takes40px(page.getByRole("switch").first()), "switch").toBe(true);
  await page.goto("/beta/settings/general?look=new");
  expect(
    await takes40px(page.getByRole("radiogroup", { name: "Appearance" }).getByRole("radio").nth(1)),
    "segment"
  ).toBe(true);
});

test("on a phone the problem drawer's controls and the report's filters take a press across 40px", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  await busyReport(page, request, testInfo, "phone-targets-report");
  expect(await takes40px(page.locator(".rnl-pill-summary").first()), "filter pill").toBe(true);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer).toBeVisible();
  await drawer.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  for (const name of ["Close", "Next problem"])
    expect(await takes40px(drawer.getByRole("button", { name, exact: true })), name).toBe(true);
});

test("inline actions in a sentence or a fold keep a 24px target on a desktop", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones have the 40px target");
  const id = await busyReport(page, request, testInfo, "desktop-targets");
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const options = page.locator(".share-nl-options > summary");
  await expect(options).toBeVisible();
  expect((await options.boundingBox()).height).toBeGreaterThanOrEqual(24);
});

/** @param {import("@playwright/test").Locator} control @returns {Promise<number>} the smaller side of the control */
const smallerSide = async (control) => {
  const { width, height } = await control.boundingBox();
  return Math.min(width, height);
};

test("Repair board tick boxes take a press across 24px on a desktop and 40px on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "tick-targets");
  await reportMenu(page, "Repair board");
  const size = isMobile ? 40 : 24;
  const board = page.locator(".team-repair-panel");
  const tick = board.locator(".issue-board-tick").first();
  await expect(tick).toBeVisible();
  expect(await smallerSide(tick), "row tick box").toBeGreaterThanOrEqual(size);
  expect(await smallerSide(board.locator(".issue-board-select-all label")), "Select all").toBeGreaterThanOrEqual(size);
  if (isMobile) expect(await takes40px(tick), "row tick box").toBe(true);
  const box = await tick.boundingBox();
  await page.mouse.click(box.x + 3, box.y + 3);
  await expect(tick.getByRole("checkbox")).toBeChecked();
});

test("the lead widget's area tick boxes take a press across 24px on a desktop and 40px on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "widget-ticks");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, reportUrl: "https://client.example/" }
  });
  await page.goto("/beta/agency?look=new&tab=widget");
  const option = page.getByRole("group", { name: "Getting found" }).locator("label").first();
  await expect(option).toBeVisible();
  expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(isMobile ? 40 : 24);
  expect(await smallerSide(option.getByRole("checkbox")), "drawn box").toBeGreaterThanOrEqual(16);
});

test("on a phone the Sites list's sort headers and pager, and the See all links, take a press across 40px", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  const email = uniqueEmail(testInfo, "list-targets");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  const hosts = Array.from({ length: 28 }, (_, index) => `shop-${index}-${testInfo.workerIndex}.example`);
  for (const host of hosts) {
    await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true, reportUrl: `https://${host}/` } });
  }
  await page.goto("/beta?look=new");
  expect(await takes40px(page.getByRole("link", { name: "See all 28 sites" })), "See all sites").toBe(true);
  await page.goto("/beta/sites?look=new");
  expect(await takes40px(page.locator(".nl-sites-table th .rl-sort").first()), "sort header").toBe(true);
  expect(await takes40px(page.locator(".nl-list-pager").getByRole("button", { name: "Next" })), "Next").toBe(true);
  await page.goto(`/beta/sites/${hosts[0]}?look=new`);
  expect(await takes40px(page.getByRole("link", { name: /^See all \d+ in the report$/ })), "See all in report").toBe(
    true
  );
});
