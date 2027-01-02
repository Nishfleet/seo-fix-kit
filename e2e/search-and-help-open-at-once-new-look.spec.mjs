import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const INPUT = "Jump to a client, site, report or page";

test.use({ serviceWorkers: "block" });

async function home(page, request, testInfo, slug) {
  await signIn(page, request, uniqueEmail(testInfo, slug), { look: "new" });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

async function settledWith(page, chunk, open) {
  const code = page.waitForResponse((response) => response.url().includes(`/assets/${chunk}-`) && response.ok());
  await open();
  await (await code).finished();
  await page.waitForLoadState("networkidle");
}

const stopTimers = async (page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);

test("the first open of search draws without waiting", async ({ page, request, isMobile }, testInfo) => {
  await settledWith(page, "CommandMenu", () => home(page, request, testInfo, "search-first-open"));
  await stopTimers(page);
  if (isMobile)
    await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "Search" }).click();
  else await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: INPUT });
  await expect(box).toBeFocused();
  await page.keyboard.type("keys");
  await expect(box).toHaveValue("keys");
});

test("what is typed while search is still loading lands in its box", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "a phone has no box to type in until search is drawn");
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/assets\/CommandMenu-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await home(page, request, testInfo, "search-slow-code");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("gr settx");
  await page.keyboard.press("Backspace");
  const box = page.getByRole("combobox", { name: INPUT });
  await expect(box).toHaveCount(0);
  release();
  await expect(box).toHaveValue("gr sett");
  await expect(box).toBeFocused();
  await expect(page).toHaveURL(/\/beta(\?|$)/);
  await box.pressSequentially("ings");
  await expect(box).toHaveValue("gr settings");
});

test("the shortcuts sheet and the Help sheet draw without waiting the first time", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await settledWith(page, isMobile ? "HelpMenuNew" : "CommandMenu", () =>
    home(page, request, testInfo, "help-first-open")
  );
  if (isMobile) {
    await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
    const help = page.getByRole("navigation", { name: "More pages" }).getByRole("button", { name: "Help" });
    await expect(help).toBeVisible();
    await stopTimers(page);
    await help.click();
    await expect(page.locator(".nl-help-sheet")).toBeVisible();
  } else {
    await stopTimers(page);
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  }
});
