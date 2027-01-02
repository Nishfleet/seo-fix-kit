import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ showTour: true });

for (const width of [900, 1024]) {
  test(`at ${width}px the tour card stays in the window when the page is scrolled back up`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "a desktop window width");
    await page.setViewportSize({ width, height: 800 });
    const email = uniqueEmail(testInfo, `tour-scroll-${width}`);
    await signIn(page, request, email, { look: "new" });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.locator(".coach-card");
    const next = card.getByRole("button", { name: "Next" });
    await expect(next).toBeFocused();
    await expect(card).toContainText("Problems, worst first");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator(".coach-spot"), "the tour has followed its target off screen").not.toBeInViewport();
    await expect(next).toBeInViewport({ ratio: 1 });
    await expect(card).toBeInViewport({ ratio: 1 });
  });
}
