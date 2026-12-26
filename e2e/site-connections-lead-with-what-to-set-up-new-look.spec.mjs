import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look site Connections leads with what to set up and says what each connection gives", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "connections-ranked");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "connections-ranked.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, reportUrl: "https://connections-ranked.example/" }
  });
  await page.goto("/beta/sites/connections-ranked.example#connections");

  const recommended = page.getByRole("region", { name: "Recommended" });
  const cards = recommended.getByRole("button");
  await expect(cards.first()).toContainText("Set up");
  expect(await cards.count()).toBeLessThanOrEqual(2);

  const rows = page.locator(".site-connection-row");
  const count = await rows.count();
  await expect(rows.locator(".site-connection-mark svg")).toHaveCount(count);
  await expect(page.getByText("Phone calls counted as leads for each landing page")).toBeVisible();
  await expect(page.locator(".site-connection-group")).toHaveCount(4);
  const printed = await rows.locator(".site-source-state:not(.visually-hidden)").allTextContents();
  expect(printed, "an unconnected row is not stamped with grey text").not.toContain("Not connected");

  await cards.first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
