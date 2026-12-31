import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("at 320px the invited teammate's pill stays on one line under a long address", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "pill-owner");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  const mate = uniqueEmail(testInfo, "a-teammate-with-a-long-address");
  const added = await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } });
  expect(added.ok()).toBe(true);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/beta/settings/team?look=new");
  const pill = page.locator(".settings-list .team-seat-tag");
  await expect(pill).toBeVisible();
  expect(await pill.evaluate((node) => node.getClientRects().length), "one unbroken pill").toBe(1);
  expect((await pill.boundingBox()).height, "one line tall").toBeLessThan(24);
});
