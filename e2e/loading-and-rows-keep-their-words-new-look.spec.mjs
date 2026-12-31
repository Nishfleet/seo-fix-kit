import { expect, signIn as signInWith, test, uniqueEmail } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {string} pattern */
async function hold(page, pattern) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("a phone's report loading shape keeps every stand-in word unseen", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the words stand in only on a phone");
  const email = await signIn(page, request, testInfo, "unseen-count");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  const release = await hold(page, `**/api/reports/${id}`);
  await page.goto(`/beta/reports/${id}?look=new`);
  const count = page.locator(".nl-skel-score-facts strong");
  await expect(count).toBeAttached();
  await expect(count).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  release();
  await expect(count).toHaveCount(0);
});

test("a free account's AI visibility loads as the upsell it becomes, never as a tracking form", async ({
  page,
  request
}, testInfo) => {
  await signInWith(page, request, uniqueEmail(testInfo, "ai-free-shape"), { look: "new" });
  for (const visit of ["first", "remembered"]) {
    await test.step(visit, async () => {
      const release = await hold(page, "**/api/ai-visibility");
      await page.goto("/beta/ai-visibility?look=new");
      const loading = page.getByRole("status", { name: "Loading AI visibility" });
      await expect(loading).toContainText("See what AI answers say about you");
      await expect(loading.locator("input")).toHaveCount(0);
      release();
      await expect(loading).toHaveCount(0);
      await page.unroute("**/api/ai-visibility");
    });
  }
});

test("the Share view's rows show which plan they come with in full", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "share-row-state");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const states = page.locator(".share-nl-row-state").filter({ hasText: "Comes with Agency Workspace" });
  await expect(states.first()).toBeVisible();
  for (const state of await states.all())
    expect(await state.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
});
