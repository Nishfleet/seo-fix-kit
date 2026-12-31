import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} locator */
const height = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().height));

test("Settings, Team holds its place while an account with no teammates loads", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "team-empty-shape"), { look: "new" });
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/team", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/settings/team");
  const card = page.getByRole("region", { name: "Teammates" });
  await expect(card.getByRole("status", { name: "Loading teammates" })).toBeVisible();
  await expect(card.locator(".app-empty-art")).toBeAttached();
  const loading = await height(card);
  release();
  await expect(card.getByRole("button", { name: "Invite" })).toBeVisible();
  await expect(card.getByRole("status")).toHaveCount(0);
  await expect.poll(async () => Math.abs((await height(card)) - loading)).toBeLessThanOrEqual(2);
});

test("a teammate with no name shows their email once, and the empty board card draws the team", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "team-no-name");
  const mate = uniqueEmail(testInfo, "nameless-mate");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });

  await page.goto(`/beta/reports/${id}#repair`);
  const team = page.locator("#report-panel-repair .team-member-card");
  await expect(team.getByText("No teammates yet. Invite one to assign problems.")).toBeVisible();
  await expect(team.locator('.app-empty-art[data-kind="team"]')).toBeVisible();

  expect((await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } })).ok()).toBe(true);
  await page.reload();
  await expect(team.locator(".team-member-row")).toContainText(mate);
  expect((await team.locator(".team-member-row").innerText()).split(mate)).toHaveLength(2);

  await page.goto("/beta/settings/team");
  const row = page.getByRole("region", { name: "Teammates" }).getByRole("listitem");
  await expect(row).toContainText("All sites");
  expect((await row.innerText()).split(mate)).toHaveLength(2);
});
