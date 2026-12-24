import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { seedSite } from "./support/seed-site.mjs";

test("Home lists sites lowest score first like Sites, and hides the range tabs until the checks span a month", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-order");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "dropped.example", [78, 80, 60]);
  await seedSite(request, email, "steady.example", [49, 50, 52]);

  await page.goto("/beta");
  const names = page.locator(".nl-home-focal .nl-band-name");
  await expect(names).toHaveCount(2);
  await expect(names.first()).toHaveText("steady.example");
  await expect(names.last()).toHaveText("dropped.example");
  await expect(page.locator(".nl-chart")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Range" })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "12 weeks" })).toHaveCount(0);

  await page.goto("/beta/sites");
  const first = page.locator(".nl-sites-table tbody tr").first().getByRole("link").first();
  await expect(first).toHaveText("steady.example");
});
