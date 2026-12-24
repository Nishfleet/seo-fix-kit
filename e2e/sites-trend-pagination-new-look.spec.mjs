import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { seedSite } from "./support/seed-site.mjs";

test("Sites draws a trend only from three checks, and the pager button that can't move looks switched off", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "sites-trend");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await seedSite(request, email, "three.example", [60, 64, 66]);
  await seedSite(request, email, "two.example", [60, 62]);
  for (let index = 0; index < 24; index += 1) {
    await request.post("/__e2e/site", {
      data: { ownerEmail: email, host: `shop-${String(index).padStart(2, "0")}.example` }
    });
  }

  await page.goto("/beta/sites");
  const rows = page.locator(".nl-sites-table tbody tr");
  await expect(rows).toHaveCount(25);
  if (!isMobile) {
    const trend = (host) => rows.filter({ hasText: host }).locator("td").nth(3);
    await expect(trend("three.example").locator("svg.nl-trend")).toHaveCount(1);
    await expect(trend("two.example").locator("svg")).toHaveCount(0);
    await expect(trend("two.example")).toHaveText("–");
  }

  const previous = page.getByRole("button", { name: "Previous" });
  const next = page.getByRole("button", { name: "Next" });
  const frame = (button) => button.evaluate((node) => getComputedStyle(node).borderTopColor);
  const transparent = "rgba(0, 0, 0, 0)";
  await expect(previous).toBeDisabled();
  expect(await frame(previous)).toBe(transparent);
  expect(await frame(next)).not.toBe(transparent);
  await next.click();
  await expect(page.getByText("26 – 26 of 26 sites")).toBeVisible();
  await expect(next).toBeDisabled();
  expect(await frame(next)).toBe(transparent);
  expect(await frame(previous)).not.toBe(transparent);
});
