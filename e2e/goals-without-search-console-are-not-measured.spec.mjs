import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("a goal with nothing connected to measure it says so instead of showing zero", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "goal-unmeasured");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}#insights`);
  const insights = page.locator("#report-panel-insights");
  await expect(insights.getByRole("heading", { name: "Goals" })).toBeVisible({ timeout: 25_000 });
  await insights.getByLabel("Target").fill("90");
  await insights.getByRole("button", { name: "Save goal" }).click();
  await expect(insights.getByText("Connect Search Console to measure")).toBeVisible();
  await expect(insights.getByText(/of 90 in the last 30 days/)).toHaveCount(0);
});

test("a saved goal is one whole card, as wide as its form, with no blank band or lone dash", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "goal-card");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}#insights`);
  const insights = page.locator("#report-panel-insights");
  await expect(insights.getByRole("heading", { name: "Goals" })).toBeVisible({ timeout: 25_000 });
  await insights.getByLabel("Target").fill("90");
  await insights.getByRole("button", { name: "Save goal" }).click();
  const card = insights.locator(".keyword-rank-row", { hasText: "Connect Search Console to measure" });
  await expect(card).toBeVisible();
  await expect(card.locator("p")).toHaveCount(0);
  await expect(card.getByText("–", { exact: true })).toHaveCount(0);
  const [cardBox, formBox] = await Promise.all([
    card.boundingBox(),
    insights.locator(".proof-goal-form").boundingBox()
  ]);
  expect(Math.abs((cardBox?.width || 0) - (formBox?.width || 0))).toBeLessThanOrEqual(1);
});
