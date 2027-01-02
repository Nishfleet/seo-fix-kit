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

for (const width of [1180, 1440]) {
  test(`an unpaid report's first-visit Fix Pack placeholder is as tall as its side column draws it at ${width}px`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "a phone draws no side column while loading");
    const email = await signIn(page, request, testInfo, `offer-room-${width}`);
    const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
    await page.setViewportSize({ width, height: 900 });
    let release = () => {};
    const held = new Promise((resolve) => (release = () => resolve(undefined)));
    await page.route(`**/api/reports/${id}`, async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(`/beta/reports/${id}?look=new`);
    const offer = page.locator(".nl-skel-offer");
    await expect(offer).toBeVisible();
    const bottom = async (/** @type {import("@playwright/test").Locator} */ card) => {
      const box = await card.boundingBox();
      return box.y + box.height;
    };
    expect(Math.abs((await bottom(offer)) - (await bottom(page.locator(".nl-skel-hero"))))).toBeLessThanOrEqual(1);
    release();
    await expect(page.locator(".nl-skel-report")).toHaveCount(0);
    const drawn = page.locator(".report-layout .nl-side > :last-child");
    await expect(drawn).toBeVisible();
    expect(Math.abs((await bottom(drawn)) - (await bottom(page.locator(".rnl-hero"))))).toBeLessThanOrEqual(1);
  });
}

for (const width of [1101, 1140, 1180, 1280]) {
  test(`an unpaid report's first-visit score card placeholder is nearly as tall as the drawn card at ${width}px`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "a phone stacks the cards");
    const email = await signIn(page, request, testInfo, `score-room-${width}`);
    await page.setViewportSize({ width, height: 900 });
    for (const host of ["orbitbikes.example", "orbit-bicycle-works-and-repairs.example"]) {
      const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: `https://${host}/` });
      let release = () => {};
      const held = new Promise((resolve) => (release = () => resolve(undefined)));
      await page.route(`**/api/reports/${id}`, async (route) => {
        await held;
        await route.fallback();
      });
      await page.goto(`/beta/reports/${id}?look=new`);
      const loading = page.locator(".nl-skel-hero");
      await expect(loading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = (await loading.boundingBox()).height;
      release();
      await expect(loading).toHaveCount(0);
      await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
      await page.waitForLoadState("networkidle");
      const after = (await page.locator(".rnl-hero").boundingBox()).height;
      expect(Math.abs(after - before), `${host}: score card ${before} then ${after}`).toBeLessThanOrEqual(20);
    }
  });
}
