import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

test("a site tracked with no competitors is asked to add them where their shares would show", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-no-rivals", { competitors: "" });
  const card = page.locator(".aiv-nl .nl-cols-main .nl-card");
  await expect(card.getByRole("heading", { name: "Who gets named" })).toBeVisible();
  await expect(card.getByText("No competitors yet")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const drawn = (await card.boundingBox()).height;

  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/api/ai-visibility", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/ai-visibility?look=new");
  const stand = page.getByRole("status", { name: "Loading AI visibility" }).locator(".aiv-nl-loading-card").first();
  await expect(stand).toBeVisible();
  expect.soft(Math.abs((await stand.boundingBox()).height - drawn), "placeholder height").toBeLessThanOrEqual(3);
  release();
  await page.unrouteAll({ behavior: "wait" });

  await card.getByRole("button", { name: "Add competitors" }).click();
  const field = page.getByRole("dialog").getByLabel("Competitors (one per line, up to 5)");
  await expect(field).toBeFocused();
  await field.fill("globex.com");
  await page.getByRole("dialog").getByRole("button", { name: /^Save/ }).click();
  await expect(card.getByText("Competitors show after the next check")).toBeVisible();
  await expect(card.getByRole("button", { name: "Add competitors" })).toHaveCount(0);
});
