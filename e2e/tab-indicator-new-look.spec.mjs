import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/**
 * Whether the selected tab's underline is drawn where a person sees it: the point 1px above the tab's bottom edge
 * (inside its 2px line) must hit the tab itself, not the tab row that clips it.
 * @param {import("@playwright/test").Locator} tab
 */
const lineShows = (tab) =>
  tab.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 1);
    return {
      hitsTab: Boolean(hit && node.contains(hit)),
      width: parseFloat(style.borderBottomWidth),
      coloured: style.borderBottomColor !== "rgba(0, 0, 0, 0)" && style.borderBottomStyle !== "none"
    };
  });

for (const width of [1440, 390]) {
  test(`in the new look the selected tab shows its line on Settings, Developers and Reports at ${width} wide`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile && width === 1440, "the phone project checks the phone width");
    if (!isMobile) await page.setViewportSize({ width, height: 900 });
    const email = uniqueEmail(testInfo, `tab-line-${width}`);
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 80 } });
    for (const [path, list] of [
      ["/beta/settings/privacy", "Settings"],
      ["/beta/developers", "Developers"],
      ["/beta/reports", "Reports"]
    ]) {
      await page.goto(path);
      const tab = page.getByRole("tablist", { name: list }).locator('[role="tab"][aria-selected="true"]');
      await expect(tab).toBeVisible();
      await tab.scrollIntoViewIfNeeded();
      await expect
        .poll(() => lineShows(tab), `${list} selected tab line`)
        .toEqual({
          hitsTab: true,
          width: 2,
          coloured: true
        });
    }
  });
}
