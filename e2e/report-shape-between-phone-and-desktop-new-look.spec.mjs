import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

for (const width of [600, 800, 900, 1024, 1180, 1440]) {
  test(`the report's first-visit loading shape keeps its tabs within a section row of where they are drawn at ${width}px`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "a phone has its own test widths");
    const email = await signIn(page, request, testInfo, `report-shape-${width}`);
    const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
    await page.setViewportSize({ width, height: 900 });
    let release = () => {};
    const held = new Promise((resolve) => (release = () => resolve(undefined)));
    await page.route(`**/api/reports/${id}`, async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(`/beta/reports/${id}?look=new`);
    const loading = page.locator(".nl-skel-report");
    await expect(loading.locator(".nl-skel-tabs")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const top = async (selector) => Math.round((await page.locator(selector).first().boundingBox()).y);
    const before = { tabs: await top(".nl-skel-tabs") };
    release();
    await expect(loading).toHaveCount(0);
    await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
    const after = { tabs: await top(".report-tabs") };
    expect(Math.abs(after.tabs - before.tabs), `tabs ${before.tabs} then ${after.tabs}`).toBeLessThanOrEqual(40);
  });
}
