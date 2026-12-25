import { expect, goToSection, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle } from "./layout-shift.mjs";

const PAGE = ".app-page, .signin-card";

/** @description Samples every frame from the first paint: for each page wrapper (or the sign-in card) it records
 * whether that node was ever drawn faded or shifted, and counts frames drawn at less than full opacity.
 * @param {import("@playwright/test").Page} page */
const sampleFrames = (page) =>
  page.addInitScript((query) => {
    const entered = new Set();
    const watch = {
      faded: 0,
      seen: new Set(),
      entered,
      reset() {
        watch.faded = 0;
        watch.seen.clear();
        entered.clear();
      }
    };
    Object.defineProperty(window, "pageFrames", { value: watch });
    const frame = () => {
      for (const node of document.querySelectorAll(query)) {
        watch.seen.add(node);
        const style = getComputedStyle(node);
        const opacity = Number(style.opacity);
        if (opacity < 1) watch.faded += 1;
        if (opacity < 1 || style.transform !== "none") entered.add(node);
      }
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }, PAGE);

/** @param {import("@playwright/test").Page} page */
const framesSoFar = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => {
            const watch = /** @type {any} */ (window).pageFrames;
            resolve({ faded: watch.faded, entrances: watch.entered.size, pages: watch.seen.size });
            watch.reset();
          })
        )
      )
  );

for (const look of ["new", "old"]) {
  test(`with reduced motion every ${look}-look route is drawn at full opacity from its first frame`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sampleFrames(page);
    await signIn(page, request, uniqueEmail(testInfo, `still-${look}`), { look });
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    expect(await framesSoFar(page), "sign in and a cold Home").toMatchObject({ faded: 0 });
    for (const [name, heading] of [
      ["Reports", "Reports"],
      ["Sites", "Sites"],
      ["Settings", "Settings"],
      ["Home", "Home"]
    ]) {
      await goToSection(page, name, isMobile);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      expect(await framesSoFar(page), name).toMatchObject({ faded: 0 });
    }
  });
}

test("with motion on a cold Home or Settings load never plays a page entrance twice", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await sampleFrames(page);
  await signIn(page, request, uniqueEmail(testInfo, "enters-once"), { look: "new" });
  for (const [path, heading] of [
    ["/beta", "Home"],
    ["/beta/settings", "Settings"]
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await settle(page);
    const frames = await framesSoFar(page);
    expect(frames.entrances, `cold ${heading}`).toBeLessThanOrEqual(1);
  }
  await goToSection(page, "Home", isMobile);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await settle(page);
  await framesSoFar(page);
  await goToSection(page, "Settings", isMobile);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await settle(page);
  expect((await framesSoFar(page)).entrances, "Settings from the sidebar").toBeLessThanOrEqual(1);
});
