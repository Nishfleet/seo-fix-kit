import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the signed-in frame reaches the window's edge without the base app's inset border", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "frame-look"), { look: "new" });
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  const frame = await page.locator("main.app-main").evaluate((main) => ({
    right: Math.round(main.getBoundingClientRect().right),
    edge: Math.round(document.documentElement.getBoundingClientRect().width),
    border: getComputedStyle(main).borderRightWidth
  }));
  expect(frame).toEqual({ right: frame.edge, edge: frame.edge, border: "0px" });
});
