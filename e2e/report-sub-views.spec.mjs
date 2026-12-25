import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";
import { openInsight } from "./support/report-session.mjs";

/**
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 */
async function busyReport(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
  return id;
}

/** @param {import("@playwright/test").Page} page */
const reportCrumb = (page) =>
  page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "orbitbikes.example" });

/** @param {import("@playwright/test").Page} page @param {string} item */
async function openView(page, item) {
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: item, exact: true }).click();
}

/**
 * @param {import("@playwright/test").Locator[]} locators
 */
async function boxesInOneFrame(locators) {
  const handles = await Promise.all(locators.map((locator) => locator.elementHandle()));
  return handles[0].evaluate(
    (_, elements) =>
      elements.map((element) => {
        const { y, width } = element.getBoundingClientRect();
        return { y, width };
      }),
    handles
  );
}

/** @param {import("@playwright/test").Locator} locator */
const widthOf = async (locator) => Math.round((await locator.boundingBox()).width);

for (const [item, heading] of [
  ["Repair board", "Repair board"],
  ["Insights", "Insights"],
  ["Share and white-label", "Share and white-label"]
]) {
  test(`${item} opens as its own page in the new look: no report summary or tab line above it, and the breadcrumb naming the report is the one way back`, async ({
    page,
    request
  }, testInfo) => {
    await busyReport(page, request, testInfo, `sub-view-${item.toLowerCase().replace(/\W+/g, "-")}`);
    await openView(page, item);
    const title = page.getByRole("heading", { level: 1, name: heading, exact: true });
    await expect(title).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }), "the view's name is the only page title").toHaveCount(1);
    await expect(page.locator(".report-header"), "the report's own header stays behind").toHaveCount(0);
    await expect(page.getByText("Assign, draft and track each fix")).toHaveCount(0);
    await expect(page.locator(".rnl-bands .nl-map-key")).toHaveCount(0);
    await expect(page.getByRole("tablist", { name: "Report sections" })).toBeHidden();
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link");
    await expect(crumbs).toHaveText(["Reports", "orbitbikes.example"]);
    await expect(page.getByRole("button", { name: "Back to report" })).toHaveCount(0);
    const box = await title.boundingBox();
    expect(box.y + (await page.evaluate(() => window.scrollY))).toBeLessThan(450);
    await reportCrumb(page).click();
    await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
    await expect(page.getByRole("tab", { name: /To fix/, selected: true })).toBeVisible();
    await expect(crumbs).toHaveText(["Reports"]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^orbitbikes\.example/);
  });
}

test("the Repair board shows one summary row and says which rows it shows", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "sub-view-board-counts");
  await openView(page, "Repair board");
  const panel = page.locator("#report-panel-repair");
  await expect(panel.locator(".team-board-count")).toHaveText(/^Showing 1–\d+ of [\d,]+ page fixes$/);
  await expect(panel.locator(".team-board-summary")).toBeVisible();
  await expect(panel.locator(".remediation-proof-history")).toHaveCount(0);
  await expect(panel.getByText("Still open", { exact: true })).toHaveCount(0);
});

test("Share and Insights fields share one width, and Post stack stacks its fields with the button under them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "sub-view-fields");
  await openView(page, "Insights");
  const insights = page.locator("#report-panel-insights");
  await openInsight(page, "Post stack");
  const keyword = insights.getByLabel("Keyword", { exact: true });
  const subreddit = insights.getByLabel("Your subreddit (optional)");
  await expect(keyword).toBeVisible();
  await expect(insights.getByRole("button", { name: "Draft posts" })).toBeVisible();
  const [keywordBox, subredditBox, draftBox] = await boxesInOneFrame([
    keyword,
    subreddit,
    insights.getByRole("button", { name: "Draft posts" })
  ]);
  expect(subredditBox.y).toBeGreaterThan(keywordBox.y);
  expect(Math.abs(keywordBox.width - subredditBox.width)).toBeLessThan(2);
  expect(draftBox.y).toBeGreaterThan(subredditBox.y);
  const insightsWidth = Math.round(keywordBox.width);
  expect(insightsWidth).toBeLessThanOrEqual(640);
  await reportCrumb(page).click();
  await openView(page, "Share and white-label");
  const clientName = page.locator("#report-panel-share").getByLabel("Client name");
  await expect(clientName).toBeVisible();
  const shareWidth = await widthOf(clientName);
  expect(shareWidth).toBeLessThanOrEqual(640);
  if (!isMobile) expect(Math.abs(shareWidth - insightsWidth)).toBeLessThan(2);
});

test("Back from a report sub-view returns to the report, and its own Back link does the same", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "subview-back");
  const tabs = page.getByRole("tablist", { name: "Report sections" });
  const toFix = tabs.getByRole("tab", { name: /^To fix/ });
  await expect(toFix).toHaveAttribute("aria-selected", "true");
  await openView(page, "Repair board");
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}\\?look=new#repair$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}\\?look=new$`));
  await expect(tabs).toBeVisible();
  await expect(toFix).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toHaveCount(0);

  await openView(page, "Insights");
  await page.evaluate(() => {
    const back = window.history.back.bind(window.history);
    window.history.back = () => window.setTimeout(back, 150);
  });
  await reportCrumb(page).click();
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}\\?look=new$`));
  await expect(toFix).toBeFocused();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: "Insights", exact: true })).toBeVisible();
});

test("a hash change from a link opens that report view or tab in full, never a half state", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "subview-hash");
  const tabs = page.getByRole("tablist", { name: "Report sections" });
  await page.evaluate(() => (window.location.hash = "#share"));
  await expect(page.getByRole("heading", { level: 1, name: "Share and white-label", exact: true })).toBeVisible();
  await expect(tabs).toBeHidden();
  await page.evaluate(() => (window.location.hash = "#pages"));
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("tab", { selected: true })).toHaveText(/^Pages/);
  await expect(page.locator("#report-panel-pages")).toBeVisible();
  await page.evaluate(() => (window.location.hash = "#repair"));
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeVisible();
  await expect(tabs).toBeHidden();
  await page.goBack();
  await expect(tabs.getByRole("tab", { selected: true })).toHaveText(/^Pages/);
});

test("on a phone the Repair board filters start at the content edge and each row's status sits beside its severity", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone layout");
  await busyReport(page, request, testInfo, "sub-view-board-phone");
  await openView(page, "Repair board");
  const panel = page.locator("#report-panel-repair");
  await expect(panel.locator(".issue-board-row").first()).toBeVisible();
  const layout = await panel.evaluate((element) => {
    const heading = element.querySelector(".team-repair-panel .queue-heading").getBoundingClientRect();
    const filter = element.querySelector(".repair-filters .repair-filter").getBoundingClientRect();
    const summary = element.querySelector(".issue-board-summary");
    const severity = summary.querySelector(":scope > .status-pill").getBoundingClientRect();
    const status = summary.querySelector(".issue-board-meta .status-pill").getBoundingClientRect();
    return {
      filterInset: Math.round(filter.left - heading.left),
      statusGap: Math.round(status.left - severity.right),
      sameLine: Math.abs(status.top + status.height / 2 - (severity.top + severity.height / 2)) < 4
    };
  });
  expect(layout.filterInset).toBe(0);
  expect(layout.statusGap).toBeGreaterThanOrEqual(0);
  expect(layout.statusGap).toBeLessThanOrEqual(16);
  expect(layout.sameLine).toBe(true);
});

test("a report sub-view names the report and its check date, carries its own actions, and titles the tab after itself", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "sub-view-context");
  await page.setViewportSize({ width: 1280, height: 900 });
  await openView(page, "Repair board");
  const head = page.locator(".rr5-view-head");
  await expect(head.locator(".rr5-view-meta")).toHaveText(/^orbitbikes\.example · Checked \S/);
  await expect(page).toHaveTitle("Repair board · orbitbikes.example · SEO Fix Kit");
  const filters = page.locator("#report-panel-repair .repair-filters");
  const [headBox, filterBox, panelBox] = await Promise.all([
    head.boundingBox(),
    filters.boundingBox(),
    page.locator("#report-panel-repair").boundingBox()
  ]);
  expect(filterBox.y - (headBox.y + headBox.height), "the filters sit right under the heading").toBeLessThan(40);
  expect(filterBox.x - panelBox.x, "the filters start at the content edge").toBeLessThan(4);
  await page.goBack();
  await openView(page, "Share and white-label");
  await expect(head.getByRole("link", { name: "Download PDF" })).toBeVisible();
  await expect(page).toHaveTitle("Share and white-label · orbitbikes.example · SEO Fix Kit");
});
