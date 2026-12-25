import { expect, test } from "./fixtures.mjs";
import { signInByEmail } from "./support/sign-in-by-email.mjs";

test("in the new look a site with no audit shows one line and its one action, with no frame", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signInByEmail(page, request, testInfo, "flat-empty");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "flat-empty.example" } });
  await page.goto("/beta/sites/flat-empty.example?look=new");
  const empty = page.locator(".nl-site-noaudit");
  await expect(empty).toContainText("No audit yet");
  await expect(page.locator(".nl-card .app-empty-state")).toHaveCount(0);
  const box = await empty.evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopStyle, background: style.backgroundColor };
  });
  expect(box).toEqual({ border: "none", background: "rgba(0, 0, 0, 0)" });
  await expect(page.getByRole("button", { name: "Run an audit" })).toHaveCount(1);
  await expect(empty.getByRole("button", { name: "Run an audit" })).toBeVisible();
  if (!isMobile) {
    const text = empty.locator(".nl-caption");
    const fits = await text.evaluate(
      (element) => element.getBoundingClientRect().height < parseFloat(getComputedStyle(element).fontSize) * 2
    );
    expect(fits, "the one-line hint stays on one line on a computer").toBe(true);
  }
});
