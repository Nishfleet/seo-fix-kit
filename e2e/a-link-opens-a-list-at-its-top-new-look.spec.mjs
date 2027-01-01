import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page */
const scrollTop = (page) => page.evaluate(() => Math.round(window.scrollY));

/** @param {import("@playwright/test").Page} page @returns {Promise<void>} */
async function toTheFoot(page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await scrollTop(page), "the foot sits below the first screen").toBeGreaterThan(200);
}

const LISTS = [
  { name: "Reports", path: "/beta/reports", seed: "reports" },
  { name: "Sites", path: "/beta/sites", seed: "sites" }
];

for (const list of LISTS) {
  test(`the ${list.name} link in the app's menu opens the list at its top, from page 2 or page 1`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `top-${list.seed}`);
    await signIn(page, request, email, { look: "new" });
    for (let index = 0; index < 50; index += 1) {
      if (list.seed === "sites")
        await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site${index}.example` } });
      else
        await request.post("/__e2e/reports", {
          data: { ownerEmail: email, daysAgo: index, reportUrl: `https://site${index}.example/` }
        });
    }
    await page.goto(list.path);
    const range = page.locator(".rl-range");
    const link = page.getByRole("link", { name: list.name, exact: true }).filter({ visible: true }).first();
    await expect(range).toContainText("of 50");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(range).toContainText(/^26 – 50/);
    await toTheFoot(page);
    await link.click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(range).toContainText(/^1 – 25/);
    await expect.poll(() => scrollTop(page)).toBe(0);

    await toTheFoot(page);
    await link.click();
    await expect.poll(() => scrollTop(page)).toBe(0);
  });
}
