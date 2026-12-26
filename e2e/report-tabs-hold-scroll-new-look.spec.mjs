import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("going back to a report tab already opened leaves the page where the reader had it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the jump shows where the tab strip sits mid-page on a phone");
  await page.setViewportSize({ width: 390, height: 844 });
  const email = await signIn(page, request, testInfo, "tab-scroll");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
  const tab = (name) => page.getByRole("tab", { name });
  await tab(/^Fixed/).evaluate((element) =>
    window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 300)
  );
  const held = await page.evaluate(() => window.scrollY);
  for (const name of [/^Pages/, /^Fixed/, /^Pages/]) {
    await tab(name).tap();
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await page.evaluate(
      () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)))
    );
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - held), String(name)).toBeLessThanOrEqual(1);
  }
});
