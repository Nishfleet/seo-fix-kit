import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

test("switching the tracked site starts that site afresh and Back returns to the site before", async ({
  page,
  request
}, testInfo) => {
  const email = await trackedSite(page, request, testInfo, "aiv-switch", { host: "first-aiv.example" });
  await page.goto("/beta/ai-visibility?look=new&view=add");
  const add = page.getByRole("dialog", { name: "Track another site" });
  await add.getByLabel("Your site").fill("second-aiv.example");
  await add.getByRole("button", { name: "Start tracking" }).click();
  const sites = page.getByRole("navigation", { name: "Tracked sites" });
  await expect(sites.getByRole("button", { name: "second-aiv.example" })).toBeVisible();
  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });

  await page.goto("/beta/ai-visibility?look=new");
  const first = sites.getByRole("button", { name: "first-aiv.example" });
  await expect(first).toHaveAttribute("aria-current", "page");
  const filters = page.getByRole("tablist", { name: "Filter questions" });
  await filters.getByRole("tab").nth(1).click();
  await expect(page).toHaveURL(/[?&]questions=/);

  await sites.getByRole("button", { name: "second-aiv.example" }).click();
  await expect(sites.getByRole("button", { name: "second-aiv.example" })).toHaveAttribute("aria-current", "page");
  await expect(page, "the first site's question filter doesn't follow to the second").not.toHaveURL(/questions=/);
  await expect(filters.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");

  await page.goBack();
  await expect(first, "Back returns to the site before").toHaveAttribute("aria-current", "page");
  await expect(page, "with its filter as it was").toHaveURL(/[?&]questions=/);
  await expect(filters.getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");
});
