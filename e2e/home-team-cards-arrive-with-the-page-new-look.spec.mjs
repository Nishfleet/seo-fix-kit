import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

async function addTeammate(page, request, owner, mate) {
  await signIn(page, request, owner, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: owner, offerKey: "agency_workspace", subscription: true } });
  const added = await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } });
  expect(added.ok()).toBe(true);
}

async function signInAs(page, request, email) {
  await page.context().clearCookies({ name: /sfk/ });
  await page.evaluate(() => localStorage.clear());
  await signIn(page, request, email, { look: "new" });
}

const holdLiveAnswers = async (page) => {
  await page.route("**/api/team/workspaces", () => {});
  await page.route("**/api/account/security", () => {});
};

test("a team invite is on Home as soon as Home is, and stays gone once declined", async ({
  page,
  request
}, testInfo) => {
  const owner = uniqueEmail(testInfo, "invite-owner");
  const mate = uniqueEmail(testInfo, "invite-mate");
  await addTeammate(page, request, owner, mate);
  await signInAs(page, request, mate);

  await holdLiveAnswers(page);
  await page.goto("/beta");
  await expect(page.locator(".nl-home-title")).toBeVisible();
  const card = page.getByRole("region", { name: `${owner} invited you to their workspace` });
  expect(await card.isVisible()).toBe(true);

  await page.unroute("**/api/team/workspaces");
  await page.goto("/beta");
  await card.getByRole("button", { name: "Decline" }).click();
  await expect(card).toHaveCount(0);
  await holdLiveAnswers(page);
  await page.goto("/beta");
  await expect(page.locator(".nl-home-title")).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("the passkey a team workspace asks for is on Home, button and all, as soon as Home is", async ({
  page,
  request
}, testInfo) => {
  const owner = uniqueEmail(testInfo, "rule-owner");
  const mate = uniqueEmail(testInfo, "rule-mate");
  await addTeammate(page, request, owner, mate);
  const rule = await page.request.put("/api/account/team-sign-in", { data: { requirePasskey: true } });
  expect(rule.ok()).toBe(true);
  await signInAs(page, request, mate);
  const joined = await page.request.post("/api/team/invites", { data: { owner, accept: true } });
  expect(joined.ok()).toBe(true);

  await holdLiveAnswers(page);
  await page.goto("/beta");
  await expect(page.locator(".nl-home-title")).toBeVisible();
  const card = page.getByRole("region", { name: `Sign in with a passkey to open ${owner}’s workspace` });
  expect(await card.isVisible()).toBe(true);
  expect(await card.getByRole("button", { name: "Add a passkey" }).isVisible()).toBe(true);
});
