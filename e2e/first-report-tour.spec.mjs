import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test.use({ showTour: true });

async function signIn(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "tour");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  return email;
}

test("the first report shows a short tour once, and it can be skipped", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}`);

  const card = page.getByRole("dialog", { name: "Your score" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("1 of 4");
  const spot = await page.locator(".coach-spot").boundingBox();
  const ring = await page.locator(".score-ring").boundingBox();
  expect(spot.x).toBeLessThanOrEqual(ring.x);
  expect(spot.x + spot.width).toBeGreaterThanOrEqual(ring.x + ring.width);
  await testInfo.attach("tour-step-1", { body: await page.screenshot(), contentType: "image/png" });

  await card.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("dialog", { name: "Problems, worst first" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  const board = page.getByRole("dialog", { name: "Track every fix" });
  await expect(board).toBeVisible();
  await board.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("dialog", { name: "Problems, worst first" })).toBeVisible();
  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(page.locator(".coach-card")).toHaveCount(0);

  const seen = await (await page.request.get("/api/tours")).json();
  expect(seen.seen).toContain("first-report");

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator(".score-ring")).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.locator(".coach-card")).toHaveCount(0);
});
