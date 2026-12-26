import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

/** @param {import("@playwright/test").APIRequestContext} request @param {string} email @param {number} count */
async function seedReports(request, email, count) {
  for (let index = 0; index < count; index += 1)
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 60 + index, reportUrl: `https://list-${index}.example/` }
    });
}

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

test("the top bar holds still while a list's code arrives and the list grows past the window", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones draw overlay scrollbars, which take no room");
  const email = uniqueEmail(testInfo, "list-cls");
  await signIn(page, request, email, { look: "new" });
  await seedReports(request, email, 30);
  await watchLayoutShifts(page);
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/ReportsListNew-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/reports?look=new", { waitUntil: "commit" });
  await expect(page.locator(".nl-topbar-inner"), "the top bar draws before the list's code arrives").toBeVisible();
  release();
  await expect(page.locator("#app-main h1")).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
  expect(await shiftSinceStart(page, { outside: ".nl-page" }), "nothing outside the page body moves").toBe(0);
});

test("a list's search field keeps one width on a wide window and fills the row on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "list-width");
  await signIn(page, request, email, { look: "new" });
  for (let index = 0; index < 26; index += 1)
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site-${index}.example` } });
  await seedReports(request, email, 3);
  if (!isMobile) await page.setViewportSize({ width: 1710, height: 984 });
  for (const path of ["/beta/reports", "/beta/sites"]) {
    await page.goto(`${path}?look=new`);
    const search = page.locator("#app-main .rl-search").first();
    await expect(search, path).toBeVisible();
    const [field, frame] = await search.evaluate((node) => [
      node.getBoundingClientRect().width,
      node.closest(".nl-page").getBoundingClientRect().width
    ]);
    if (isMobile) expect(field, path).toBeGreaterThan(frame - 2);
    else expect(field, path).toBeLessThanOrEqual(320);
  }
});
