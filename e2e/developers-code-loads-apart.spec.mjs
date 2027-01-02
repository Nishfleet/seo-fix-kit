import { expect, goToSection, signIn, test, uniqueEmail } from "./fixtures.mjs";

const PANEL_CODE = /DeveloperApiPanel/;
const PLACEHOLDER = "Loading developer settings";

test.use({ serviceWorkers: "block" });

/** @param {import("@playwright/test").Page} page @returns {Promise<() => Promise<boolean>>} whether the page has drawn
 *   the placeholder that stands in for Developers while its code is on the way */
async function watchForPlaceholder(page) {
  await page.addInitScript((label) => {
    new window.MutationObserver(() => {
      if (document.querySelector(`[aria-label="${label}"]`)) Reflect.set(window, "placeholderDrawn", true);
    }).observe(document, { childList: true, subtree: true });
  }, PLACEHOLDER);
  return () => page.evaluate(() => Boolean(Reflect.get(window, "placeholderDrawn")));
}

test("Developers draws with no placeholder from code the first screen does not carry", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const placeholderDrawn = await watchForPlaceholder(page);
  await signIn(page, request, uniqueEmail(testInfo, "developers-code"));
  const panelCode = page.waitForResponse(PANEL_CODE);

  await page.goto("/beta");
  await panelCode;
  await page.waitForLoadState("networkidle");
  await goToSection(page, "Developers", isMobile);
  await expect(page.getByRole("tab", { name: "API keys" })).toBeVisible();
  expect(await placeholderDrawn()).toBe(false);

  await page.goto("/beta/developers");
  await expect(page.getByRole("tab", { name: "API keys" })).toBeVisible();
  expect(await placeholderDrawn()).toBe(false);
});

test("opening Developers before its code arrives leaves focus where it was put while the page fills in", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(PANEL_CODE, async (route) => {
    await held;
    await route.continue();
  });
  await signIn(page, request, uniqueEmail(testInfo, "developers-late-code"));

  await page.goto("/beta");
  await goToSection(page, "Developers", isMobile);
  await expect(page.getByRole("status", { name: PLACEHOLDER })).toBeVisible();
  const arrived = isMobile
    ? page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" })
    : page.getByRole("heading", { level: 1, name: "Developers" });
  await expect(arrived).toBeFocused();

  release();
  await expect(page.getByRole("tab", { name: "API keys" })).toBeVisible();
  await expect(arrived).toBeFocused();
});
