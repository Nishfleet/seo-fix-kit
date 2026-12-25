import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport } from "./support/report-session.mjs";

test("an empty Fixed tab offers a real Check again button and drops the dashed frame", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-fixed");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Fixed/ });
  const empty = panel.locator(".app-empty-state");
  await expect(empty).toBeVisible();
  await expect(empty).not.toContainText("press Check again");
  await expect(empty.getByRole("button", { name: "Check again" })).toBeEnabled();
  await expect(empty).toHaveCSS("border-top-style", "none");
});

test("the Fixed tab's empty state starts at the left like the other empty states", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-fixed");
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Fixed/ });
  const empty = panel.locator(".app-empty-state");
  await expect(empty).toBeVisible();
  await expect(empty).not.toHaveCSS("justify-content", "center");
  await expect(empty).toHaveCSS("text-align", "start");
  const picture = (await empty.locator(".app-empty-icon").boundingBox()) || { x: 9999 };
  const heading = (await panel.getByRole("heading").first().boundingBox()) || { x: 0 };
  expect(Math.abs(picture.x - heading.x)).toBeLessThan(2);
});

test("the Fixed tab heads its list with since the last check", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r6-fixed-title");
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  await expect(page.locator("#fixed-title")).toHaveText("Fixed since the last check");
});
