import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, email = uniqueEmail(testInfo, "comments")) {
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("a comment on a repair board item mentions a teammate picked from the @ menu", async ({
  browser,
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  const mate = `mate-${Date.now()}@example.com`;
  const added = await page.request.post("/api/team/members", {
    data: { email: mate, name: "Mia Mate", role: "editor" }
  });
  expect(added.ok()).toBe(true);
  const mateContext = await browser.newContext();
  const matePage = await mateContext.newPage();
  await signIn(matePage, request, testInfo, mate);
  await matePage.getByRole("button", { name: "Join" }).click();
  await expect(matePage.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await mateContext.close();

  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board" }).click();
  const card = page.locator(".issue-board-card").first();
  await card.locator("summary").click();
  const box = card.getByRole("combobox", { name: "Add a comment" });
  await box.fill("Can you take this one ");
  await box.press("End");
  await box.pressSequentially("@mi");
  await expect(card.getByRole("listbox").getByRole("option", { name: /Mia Mate/ })).toBeVisible();
  await box.press("Enter");
  await expect(box).toHaveValue(`Can you take this one @${mate} `);
  await box.pressSequentially("today?");
  await card.getByLabel("Client can see this").check();
  await card.getByRole("button", { name: "Comment" }).click();

  const comment = card.locator(".issue-comment").first();
  await expect(comment.locator(".issue-comment-mention")).toHaveText("@Mia Mate");
  await expect(comment).toContainText("today?");
  await expect(comment).toContainText("Client can see");
  await expect(box).toHaveValue("");
  await testInfo.attach("repair-board-comment", {
    body: await card.screenshot(),
    contentType: "image/png"
  });

  await comment.getByRole("button", { name: "Delete" }).click();
  await comment.getByRole("button", { name: "Delete comment" }).click();
  await expect(card.locator(".issue-comment")).toHaveCount(0);
});
