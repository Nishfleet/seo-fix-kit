import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} locator */
const colour = (locator) => locator.evaluate((node) => getComputedStyle(node).color);
/** @param {import("@playwright/test").Locator} locator */
const left = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().left));

test("an approved fix is one colour on the board and on its proposal, and its row lines up with open ones", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "one-tone");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}#repair`);
  const rows = page.locator("#report-panel-repair .repair-proposal-row");
  const approved = rows.filter({ hasText: "Product schema has no price on /products/oak-shelf-1" });
  const open = rows.filter({ hasText: "Product schema has no price on /products/ash-shelf-2" });
  await approved.getByRole("button", { name: "Approve", exact: true }).click();
  const pill = approved.locator("summary .status-pill").last();
  await expect(pill).toHaveText("Approved");

  const onBoard = page
    .locator("#report-panel-repair .issue-board-meta .status-pill")
    .filter({ hasText: "Approved" })
    .first();
  await expect(onBoard).toBeVisible();
  await expect.poll(async () => (await colour(pill)) === (await colour(onBoard))).toBe(true);
  expect(await left(approved.locator(".proposal-row-title"))).toBe(await left(open.locator(".proposal-row-title")));
});
