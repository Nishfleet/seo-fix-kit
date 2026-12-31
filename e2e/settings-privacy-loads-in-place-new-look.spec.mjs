import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle } from "./layout-shift.mjs";

/** @param {import("@playwright/test").Locator} locator @returns {Promise<number[][]>} */
const places = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return [Math.round(box.left), Math.round(box.top + window.scrollY)];
    })
  );

test("Settings, Privacy and data loads with its heading and rows where the page then draws them", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "privacy-shape"), { look: "new" });
  const release = await holdRequests(page, "**/api/account/search-term-sharing");
  await page.goto("/beta/settings/privacy?look=new");
  const card = page.locator("#settings-panel > .app-card");
  const placeholder = page.locator("#settings-panel > .app-card.nl-ghost");
  await expect(placeholder.locator(".email-updates-row h3").first()).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading privacy and data" })).toHaveCount(1);
  await expect(placeholder.locator("[id], form, dialog")).toHaveCount(0);
  await settle(page);
  const shape = await places(card.locator("h2, .email-updates-row h3"));
  release();
  await expect(placeholder).toHaveCount(0);
  await expect(card.locator(".email-updates-row h3").first()).toBeVisible();
  await settle(page);
  const drawn = await places(card.locator("h2:visible, .email-updates-row h3:visible"));
  expect(shape.length, "a heading and every row").toBe(drawn.length);
  drawn.forEach(([left, top], index) => {
    expect(Math.abs(shape[index][0] - left), `block ${index} left`).toBeLessThanOrEqual(2);
    expect(Math.abs(shape[index][1] - top), `block ${index} top`).toBeLessThanOrEqual(2);
  });
});
