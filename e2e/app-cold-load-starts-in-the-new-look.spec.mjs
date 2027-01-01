import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

/** @param {import("@playwright/test").Page} page holds the workspace code back, and returns the release */
async function holdWorkspace(page) {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/BetaApp-[^/]*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("a cold load of a signed-in page is white in the new look, with no floating Chat button", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "cold-load");
  await signIn(page, request, email, { look: "new" });
  await expect
    .poll(async () => (await page.context().cookies()).some((cookie) => cookie.name === "sfk_look"))
    .toBe(true);
  const release = await holdWorkspace(page);
  const response = await page.goto("/beta/settings/general", { waitUntil: "commit" });
  expect(await response.text()).toMatch(/<html[^>]* data-look="new"/);
  await expect(page.locator("#sfk-chat")).toBeAttached();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator(".sfk-chat-toggle")).toBeHidden();
  release();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
});

test("a cold load without the new look is not marked as the new look", async ({ page, request }, testInfo) => {
  test.skip(NEW_LOOK_ON, "the new look is on for everyone");
  const email = uniqueEmail(testInfo, "cold-load-old");
  await signIn(page, request, email);
  const response = await page.goto("/beta/settings/general");
  expect(await response.text()).not.toMatch(/<html[^>]* data-look=/);
});
