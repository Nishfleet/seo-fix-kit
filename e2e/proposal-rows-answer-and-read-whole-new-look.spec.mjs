import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const TITLE = "Harbor Bikes: technical SEO repair plan for the shop, the blog and every location page";

async function proposals(page, request, testInfo, label, title = "Harbor plan") {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://harbor.example/" } })
  ).json();
  const made = await page.request.post(`/api/reports/${id}/proposals`, {
    data: { title, price: 1200, currency: "USD", bookingUrl: "https://book.example/x" }
  });
  expect(made.ok()).toBe(true);
  await page.goto("/beta/agency?look=new&tab=proposals");
  const row = page.getByRole("table", { name: "Proposals" }).locator("tbody tr");
  await expect(row).toHaveCount(1);
  return {
    row,
    more: page.getByLabel(`More for ${title}`),
    menu: row.locator("details"),
    notices: page.getByRole("region", { name: "Notifications" })
  };
}

test("a row menu answer closes the menu, returns to its button and offers Undo", async ({
  page,
  request
}, testInfo) => {
  const { row, more, menu, notices } = await proposals(page, request, testInfo, "answer-closes");
  await more.click();
  await page.getByRole("button", { name: "Client said yes" }).click();
  await expect(menu).not.toHaveAttribute("open");
  await expect(more).toBeFocused();
  await expect(notices).toContainText("“Harbor plan” marked as won.");

  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(notices).toContainText("Put back the answer on “Harbor plan”.");
  await expect(row.locator("td.agency-nl-date")).not.toContainText("Client said yes");

  await more.click();
  await page.getByRole("button", { name: "Client said no" }).click();
  await expect(menu).not.toHaveAttribute("open");
  await expect(notices).toContainText("“Harbor plan” marked as lost.");
  await more.click();
  await page.getByRole("button", { name: "Clear answer" }).click();
  await expect(menu).not.toHaveAttribute("open");
  await expect(notices).toContainText("“Harbor plan” has no answer now.");
});

test("a confirmed withdraw closes the row menu at once and says so", async ({ page, request }, testInfo) => {
  const { more, menu, notices } = await proposals(page, request, testInfo, "withdraw-closes");
  let finish = () => {};
  const gate = new Promise((resolve) => (finish = () => resolve(undefined)));
  await page.route("**/api/agency/proposals/*", async (route) => {
    await gate;
    await route.continue();
  });
  await more.click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await page.getByRole("button", { name: "Withdraw proposal" }).click();
  await expect(menu).not.toHaveAttribute("open");
  await expect(more).toBeFocused();
  finish();
  await expect(notices).toContainText("Proposal withdrawn.");
  await expect(page.getByRole("heading", { name: "No proposals yet" })).toBeVisible();
});

test("a won or lost proposal carries a toned pill", async ({ page, request }, testInfo) => {
  const { row, more } = await proposals(page, request, testInfo, "outcome-pill");
  const pill = (word) => row.getByText(word, { exact: true }).filter({ visible: true });
  const colour = (word) => pill(word).evaluate((element) => getComputedStyle(element).color);

  await more.click();
  await page.getByRole("button", { name: "Client said yes" }).click();
  await expect(pill("Won")).toHaveClass(/agency-nl-pill-won/);
  const won = await colour("Won");

  await more.click();
  await page.getByRole("button", { name: "Clear answer" }).click();
  await expect(pill("Won")).toHaveCount(0);
  await more.click();
  await page.getByRole("button", { name: "Client said no" }).click();
  await expect(pill("Lost")).toHaveClass(/agency-nl-pill-lost/);
  expect(await colour("Lost"), "won and lost differ in colour").not.toBe(won);
});

test("a long proposal title is shown whole, and so is how many fixes it prices", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const { row } = await proposals(page, request, testInfo, "whole-title", TITLE);
  for (const width of isMobile ? [390] : [1440, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    const cell = row.locator("td.agency-nl-client");
    await expect(cell.getByRole("link", { name: TITLE })).toBeVisible();
    const cut = await cell.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(cut, `nothing is cut at ${width}`).toBeLessThanOrEqual(0);
  }
});

test("Copy link stays clear of the row menu button", async ({ page, request, isMobile }, testInfo) => {
  const { row, more } = await proposals(page, request, testInfo, "copy-clear");
  for (const width of isMobile ? [320, 390] : [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const copy = await row.getByRole("button", { name: "Copy link" }).boundingBox();
    const button = await more.boundingBox();
    expect(button.x - (copy.x + copy.width), `gap at ${width}`).toBeGreaterThanOrEqual(8);
  }
});

test("withdrawing one of two proposals moves focus to the other row's menu", async ({ page, request }, testInfo) => {
  await proposals(page, request, testInfo, "withdraw-next");
  const reports = await (await page.request.get("/api/agency/proposals")).json();
  const made = await page.request.post(`/api/reports/${reports.proposals[0].reportId}/proposals`, {
    data: { title: "Second plan", price: 900, currency: "USD", bookingUrl: "https://book.example/x" }
  });
  expect(made.ok()).toBe(true);
  await page.reload();
  const table = page.getByRole("table", { name: "Proposals" });
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await page.getByLabel("More for Second plan").click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await page.getByRole("button", { name: "Withdraw proposal" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByLabel("More for Harbor plan")).toBeFocused();
});
