import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("areas ticked while the lead widget is off are still ticked after a reload and once it is turned on", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "widget-off-areas");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.goto("/beta/agency?tab=widget");
  const speed = page.getByRole("checkbox", { name: "Speed" });
  await expect(speed).toBeVisible();

  const saved = page.waitForResponse((response) => response.request().method() === "PUT");
  await speed.click();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(speed).toBeChecked();
  expect((await (await page.request.get("/api/agency/widget")).json()).active).toBe(false);

  await page.request.post("/api/widget", { data: {}, headers: { origin: new URL(page.url()).origin } });
  await page.reload();
  await expect(speed).toBeChecked();
  expect((await (await page.request.get("/api/agency/widget")).json()).active).toBe(true);
});
