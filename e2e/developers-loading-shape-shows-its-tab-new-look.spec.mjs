import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

for (const tab of ["integrations", "docs"]) {
  test(`the Developers loading shape shows its selected ${tab} tab on a phone`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "the tab row only scrolls on a phone");
    const email = uniqueEmail(testInfo, `shape-${tab}`);
    await signIn(page, request, email, { look: "new" });
    await page.setViewportSize({ width: 320, height: 740 });
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(/DeveloperApiPanel[^/]*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/beta/developers/${tab}`, { waitUntil: "commit" });
    const selected = page.locator('.nl-skel-tabstrip > a[aria-current="page"]');
    await expect(selected).toBeAttached();
    await expect(selected).toBeInViewport({ ratio: 0.9 });
    const before = await selected.boundingBox();
    release();
    const opened = page.getByRole("tab", { selected: true });
    await expect(opened).toBeInViewport({ ratio: 0.9 });
    expect(Math.abs((await opened.boundingBox()).x - before.x), "the tab row does not jump sideways").toBeLessThan(2);
  });
}
