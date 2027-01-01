import { expect, test } from "./fixtures.mjs";
import { unnamedSite } from "./support/ai-visibility-site.mjs";
import { signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} locator */
const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());

/** @param {import("@playwright/test").Page} page */
async function holdData(page) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/api/ai-visibility", async (route) => {
    await held;
    await route.continue();
  });
  return async () => {
    release();
    await page.unrouteAll({ behavior: "wait" });
  };
}

test("on a wide screen the cards stay put when a workspace's AI visibility loads for the first time", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the note is beside its button only on a wide screen");
  const email = await signIn(page, request, testInfo, "aiv-wide-note");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://orbitbikes.example/" } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill("orbitbikes.example");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(async () => {
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
    await page.reload();
    await expect(page.locator(".aiv-single-run")).toBeVisible({ timeout: 2000 });
  }).toPass();

  for (const width of [1600, 1710]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/beta/ai-visibility?look=new");
    await expect(page.getByRole("button", { name: "Ask each question up to 3 times", exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = await box(page.locator(".aiv-body .nl-cols").first());

    await page.goto("/robots.txt");
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage))
        if (/^seofixkit_aiv_shape:.*:(ask|heights)$/.test(key)) localStorage.removeItem(key);
    });
    const release = await holdData(page);
    await page.goto("/beta/ai-visibility?look=new");
    const loading = page.getByRole("status", { name: "Loading AI visibility" });
    await expect(loading.locator(".nl-ghost-block")).toBeAttached();
    expect
      .soft(Math.abs((await box(loading.locator(".nl-cols"))).top - drawn.top), `cards at ${width}`)
      .toBeLessThanOrEqual(2);
    await release();
    await expect(loading).toHaveCount(0);
  }
});

test("Who gets named with no brand named takes the room of the brand shares, stored or not, so it loads that tall", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the empty state fits one line only on a wide screen");
  await unnamedSite(page, request, testInfo, "aiv-wide-named");
  const card = page.locator(".aiv-nl .nl-cols-main .nl-card");
  for (const width of [1440, 1710]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/beta/ai-visibility?look=new");
    await expect(card.getByRole("button", { name: "See what to do" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = await box(card);
    const [above, below] = await card.locator(".aiv-nl-named").evaluate((section) => {
      const head = section.querySelector(".nl-card-head").getBoundingClientRect();
      const empty = section.querySelector(".app-empty-state").getBoundingClientRect();
      return [empty.top - head.bottom, section.getBoundingClientRect().bottom - empty.bottom];
    });
    expect.soft(Math.abs(above - below), `empty state centred at ${width}`).toBeLessThanOrEqual(2);

    for (const stored of ["as last drawn", "nothing stored"]) {
      await page.goto("/robots.txt");
      if (stored === "nothing stored")
        await page.evaluate(() => {
          for (const key of Object.keys(localStorage))
            if (/^seofixkit_aiv_shape:.*:(named|heights)$/.test(key)) localStorage.removeItem(key);
        });
      const release = await holdData(page);
      await page.goto("/beta/ai-visibility?look=new");
      const stand = page.getByRole("status", { name: "Loading AI visibility" }).locator(".aiv-nl-loading-card").first();
      await expect(stand).toBeVisible();
      expect
        .soft(Math.abs((await box(stand)).height - drawn.height), `placeholder at ${width}, ${stored}`)
        .toBeLessThanOrEqual(3);
      await release();
      await expect(card.getByRole("button", { name: "See what to do" })).toBeVisible();
      await page.waitForLoadState("networkidle");
    }
  }
});
