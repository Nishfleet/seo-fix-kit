import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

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
  test(`${item} opens as its own page in the new look: no report summary or tab line above it, and Back returns`, async ({
    page,
    request
  }, testInfo) => {
    await busyReport(page, request, testInfo, `sub-view-${item.toLowerCase().replace(/\W+/g, "-")}`);
    await openView(page, item);
    const title = page.getByRole("heading", { level: 2, name: heading, exact: true });
    await expect(title).toBeVisible();
    await expect(page.locator(".rnl-bands .nl-map-key")).toHaveCount(0);
    await expect(page.getByRole("tablist", { name: "Report sections" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Back to report" })).toHaveCount(1);
    const box = await title.boundingBox();
    expect(box.y + (await page.evaluate(() => window.scrollY))).toBeLessThan(450);
    await page.getByRole("button", { name: "Back to report" }).click();
    await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
    await expect(page.getByRole("tab", { name: /To fix/, selected: true })).toBeVisible();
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
  await page.getByRole("button", { name: "Back to report" }).click();
  await openView(page, "Share and white-label");
  const clientName = page.locator("#report-panel-share").getByLabel("Client name");
  await expect(clientName).toBeVisible();
  const shareWidth = await widthOf(clientName);
  expect(shareWidth).toBeLessThanOrEqual(640);
  if (!isMobile) expect(Math.abs(shareWidth - insightsWidth)).toBeLessThan(2);
});
