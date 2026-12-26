import { expect, test } from "./fixtures.mjs";

const holdHomeScript = async (page) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/NewHomePage-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
};

const recordFirstDraw = () => {
  new window.MutationObserver((records, observer) => {
    if (!document.querySelector(".nh")) return;
    observer.disconnect();
    const form = document.getElementById("get-started");
    window.firstDraw = { top: form ? form.getBoundingClientRect().top : null, scrollY: window.scrollY };
  }).observe(document, { childList: true, subtree: true });
};

test.describe("a sign-up link to the new home form", () => {
  test.use({ allowFailedRequests: true });

  test("the new home is first drawn already at its sign-up form on a phone, when its code arrives after the page has loaded @old-look", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/?look=new");
    await page.addInitScript(recordFirstDraw);
    const release = await holdHomeScript(page);
    await page.goto("/#get-started", { waitUntil: "load" });
    await expect(page.locator(".nh")).toHaveCount(0);
    release();
    await expect(page.locator(".nh")).toHaveCount(1);
    const first = await page.evaluate(() => window.firstDraw);
    expect(first.top).toBeGreaterThan(0);
    expect(first.top).toBeLessThan(400);
    await expect(page.locator("#email")).toBeFocused();
  });

  test("a visitor who scrolled before the new home arrived stays where they scrolled to @old-look", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/?look=new");
    const release = await holdHomeScript(page);
    await page.goto("/#get-started", { waitUntil: "load" });
    await page.evaluate(() => {
      document.body.style.minHeight = "4000px";
      window.scrollTo(0, 1200);
    });
    release();
    await expect(page.locator(".nh")).toHaveCount(1);
    await page.evaluate(
      () => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(1200);
  });
});
