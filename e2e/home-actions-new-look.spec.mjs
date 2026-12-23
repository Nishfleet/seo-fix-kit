import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, email) {
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
}

test("in the new look a team invite sits under the Home title, fields match 32px buttons and ⋯ keeps its size", async ({
  browser,
  page,
  request
}, testInfo) => {
  const owner = uniqueEmail(testInfo, "home-owner");
  await signIn(page, request, owner);
  const mate = uniqueEmail(testInfo, "home-mate");
  expect((await page.request.post("/api/team/members", { data: { email: mate, name: "Mia Mate" } })).ok()).toBe(true);

  const mateContext = await browser.newContext();
  const matePage = await mateContext.newPage();
  await signIn(matePage, request, mate);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: mate } })).json();
  await matePage.goto("/beta");
  const invite = matePage.locator(".nl-home-actions").getByRole("heading", { name: /invited you to their workspace/ });
  await expect(invite).toBeVisible();
  const focal = matePage.locator(".nl-home-focal");
  await expect(focal).toBeVisible();
  const inviteBox = await invite.boundingBox();
  const focalBox = await focal.boundingBox();
  expect(inviteBox.y).toBeLessThan(focalBox.y);
  await expect(matePage.locator(".nl-home-actions").getByRole("button", { name: "Join" })).toBeVisible();

  await matePage.goto(`/beta/reports/${id}`);
  const more = matePage.locator(".report-header .report-menu-button svg").first();
  await expect(more).toBeVisible();
  const moreBox = await more.boundingBox();
  expect(Math.round(moreBox.width)).toBe(Math.round(moreBox.height));

  await matePage.goto("/beta/settings/general");
  const zone = matePage.locator("#regional-zone");
  await expect(zone).toBeVisible();
  const height = Math.round((await zone.boundingBox()).height);
  expect(height).toBe(testInfo.project.name === "desktop" ? 32 : 40);
  await expect(zone).toHaveCSS("border-radius", "6px");
  await mateContext.close();
});
