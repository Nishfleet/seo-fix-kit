import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page */
const scrollTop = (page) => page.evaluate(() => Math.round(window.scrollY));

/** @param {import("@playwright/test").Page} page scrolls to the foot, presses Next and waits for the next page
 * @param {import("@playwright/test").Locator} range @returns {Promise<number>} where the reader was when they pressed */
async function turnPage(page, range) {
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await next.focus();
  const before = await scrollTop(page);
  expect(before, "the pager sits below the first screen").toBeGreaterThan(200);
  await page.keyboard.press("Enter");
  await expect(range).toContainText("26");
  return before;
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").Locator} range
 * @param {number} before */
async function backToWhereItWas(page, range, before) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.goBack();
  await expect(range).toContainText(/^1 /);
  await expect.poll(() => scrollTop(page)).toBeGreaterThanOrEqual(before - 1);
  await expect.poll(() => scrollTop(page)).toBeLessThanOrEqual(before + 1);
  await expect(page.locator(":focus")).toBeInViewport();
}

const LISTS = [
  { name: "the Sites list", path: "/beta/sites", seed: "sites" },
  { name: "the Reports list", path: "/beta/reports", seed: "reports" },
  { name: "one site’s reports", path: "/beta/sites/paged.example#reports", seed: "site-reports" }
];

for (const list of LISTS) {
  test(`Back from page 2 of ${list.name} returns to the pager, with focus on screen`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `back-${list.seed}`);
    await signIn(page, request, email, { look: "new" });
    for (let index = 0; index < 30; index += 1) {
      if (list.seed === "sites")
        await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site${index}.example` } });
      else
        await request.post("/__e2e/reports", {
          data: {
            ownerEmail: email,
            daysAgo: index,
            reportUrl: list.seed === "reports" ? `https://site${index}.example/` : "https://paged.example/"
          }
        });
    }
    await page.goto(list.path);
    const range = page.locator(".rl-range");
    await expect(range).toContainText("of 30");
    const before = await turnPage(page, range);
    await backToWhereItWas(page, range, before);
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeFocused();
  });
}

test("Back to page 1 with focus on a row of page 2 focuses a control in view", async ({ page, request }, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "back-row-focus");
  await signIn(page, request, email, { look: "new" });
  for (let index = 0; index < 30; index += 1)
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site${index}.example` } });
  await page.goto("/beta/sites");
  const range = page.locator(".rl-range");
  await expect(range).toContainText("of 30");
  const before = await turnPage(page, range);
  await page.locator("main table tbody a").first().focus();
  await backToWhereItWas(page, range, before);
  await expect(page.locator("main :is(a, button):focus")).toBeInViewport();
});
