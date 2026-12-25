import { expect, test } from "./fixtures.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

const WHITE = "rgb(255, 255, 255)";
const INK = "rgb(26, 43, 66)";
const INK_3 = "rgb(91, 106, 130)";
const ACCENT_BUTTON = "rgb(0, 112, 74)";

/** @param {import("@playwright/test").Locator} locator @param {string} property */
const style = (locator, property) =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test("the CMS preview reads as a before/after diff: the old value struck, the new value an editable field, unticked rows faded and Apply the accent button", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "cms-preview-diff");
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: `${site}/`,
    pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
  });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    return route.fulfill({
      status: 302,
      headers: { location: new URL(success.pathname + success.search, page.url()).href }
    });
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
  const apply = panel.getByRole("button", { name: /^Apply \d+ change/ });
  await expect(apply).toBeVisible();

  const rows = panel.locator(".cms-rows > li");
  const firstTicked = await rows.evaluateAll((items) =>
    items.findIndex((item) => /** @type {HTMLInputElement} */ (item.querySelector("input[type=checkbox]")).checked)
  );
  expect(firstTicked).toBeGreaterThanOrEqual(0);
  const first = rows.nth(firstTicked);
  const field = first.getByRole("textbox", { name: /^New / });
  expect(await style(field, "background-color"), "the new value is a white field, not a dark tint").toBe(WHITE);
  expect(await style(field, "color"), "the new value is in ink, not grey").toBe(INK);
  expect(await style(first, "opacity"), "a ticked row is drawn at full strength").toBe("1");

  const old = rows.locator(".cms-old").first();
  await expect(old).toBeVisible();
  expect(await style(old, "text-decoration-line"), "the value there now is struck through").toBe("line-through");
  expect(await style(old, "color"), "the value there now is muted").toBe(INK_3);

  expect(await style(apply, "background-color"), "Apply is the accent button").toBe(ACCENT_BUTTON);
  expect(await style(apply, "color")).toBe(WHITE);

  await first.getByRole("checkbox").uncheck();
  expect(Number(await style(first, "opacity")), "the row just unticked fades back").toBeLessThanOrEqual(0.6);
});
