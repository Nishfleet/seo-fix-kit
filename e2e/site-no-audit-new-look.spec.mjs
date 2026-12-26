import { expect, test } from "./fixtures.mjs";
import { signInByEmail } from "./support/sign-in-by-email.mjs";

test("in the new look a site with no audit is one centred page-level empty state with its drawing and one action", async ({
  page,
  request
}, testInfo) => {
  const email = await signInByEmail(page, request, testInfo, "flat-empty");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "flat-empty.example" } });
  await page.goto("/beta/sites/flat-empty.example?look=new");
  const empty = page.locator('.app-empty-state[data-size="page"]');
  await expect(empty.getByRole("heading", { name: "No audit yet" })).toBeVisible();
  await expect(empty.locator(".app-empty-art")).toHaveAttribute("data-kind", "first-check");
  await expect(page.locator(".nl-card .app-empty-state")).toHaveCount(0);
  const box = await empty.evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopStyle, background: style.backgroundColor, align: style.textAlign };
  });
  expect(box).toEqual({ border: "none", background: "rgba(0, 0, 0, 0)", align: "center" });
  await expect(page.getByRole("button", { name: "Run an audit" })).toHaveCount(1);
  await expect(empty.getByRole("button", { name: "Run an audit" })).toBeVisible();
});
