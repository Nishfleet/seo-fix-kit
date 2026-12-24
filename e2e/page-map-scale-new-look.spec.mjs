import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the site page's Every page grid names its scale, like the report's", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "map-scale");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "scale.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70, reportUrl: "https://scale.example/" } });
  await page.goto("/beta/sites/scale.example");
  const key = page.getByRole("list", { name: "Key" });
  await expect(key).toBeVisible();
  await expect(page.locator(".crawl-map > .crawl-map-scale")).toHaveText("1 page a square");
  await expect(key, "the scale is a caption, not a key entry").not.toContainText("a square");
});
