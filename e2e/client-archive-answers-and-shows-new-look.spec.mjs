import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function agencyWithOneClient(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 80, daysAgo: 1, reportUrl: "https://oldco.example/" }
  });
}

const open = (page) =>
  page
    .getByRole("button", { name: /oldco\.example/ })
    .first()
    .click();

test("archiving and restoring a client says so, and the panel says it is archived", async ({
  page,
  request
}, testInfo) => {
  await agencyWithOneClient(page, request, testInfo, "archive-answers");
  await page.goto("/beta/agency");
  await open(page);
  const panel = page.getByRole("dialog", { name: "oldco.example" });
  const more = panel.locator("details", { has: page.locator("summary", { hasText: "More" }) });
  await more.locator("summary").click();
  await panel.getByRole("button", { name: "Archive client" }).click();
  await expect(page.getByText("oldco.example archived.")).toBeVisible();
  await expect(panel.getByText("Archived", { exact: true })).toBeVisible();
  await expect(more.locator("summary")).toHaveText("More");
  await panel.getByRole("button", { name: "Restore client" }).click();
  await expect(page.getByText("oldco.example restored.")).toBeVisible();
  await expect(panel.getByText("Archived", { exact: true })).toHaveCount(0);
});

test("with every client archived the Clients tab says so and offers to show them", async ({
  page,
  request
}, testInfo) => {
  await agencyWithOneClient(page, request, testInfo, "all-archived");
  const archived = await page.request.patch("/api/agency/clients/oldco.example", { data: { archived: true } });
  expect(archived.ok()).toBe(true);
  await page.goto("/beta/agency");
  await expect(page.getByRole("heading", { name: "Every client is archived" })).toBeVisible();
  await page.getByRole("button", { name: "See archived clients" }).click();
  await expect(page.getByRole("table", { name: "Archived clients" })).toContainText("oldco.example");
  await expect(page.getByRole("button", { name: "Hide archived" })).toBeFocused();
});
