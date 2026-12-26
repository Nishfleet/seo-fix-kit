import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Developers on a phone fades its tab row and uses the app's checkboxes for webhook sites", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the tab row only scrolls on a phone");
  const email = uniqueEmail(testInfo, "dev-phone");
  await signIn(page, request, email, { look: "new" });
  for (const host of ["one-dev.example", "two-dev.example"])
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta/developers/webhooks");
  const tabs = page.getByRole("tablist", { name: "Developers" });
  await expect(tabs).toBeVisible();
  await expect
    .poll(() => tabs.evaluate((node) => (node.dataset.more || "") + "|" + getComputedStyle(node).maskImage))
    .toMatch(/end\|linear-gradient/);

  const box = page.getByRole("group", { name: "Only for these sites" }).getByRole("checkbox").first();
  await expect(box).toBeVisible();
  const look = await box.evaluate((node) => {
    const style = getComputedStyle(node);
    return { width: style.width, height: style.height, accent: style.accentColor !== "auto" };
  });
  expect(look).toEqual({ width: "16px", height: "16px", accent: true });
});

test("in the new look a phone Integrations row gives the words the row's width, with status and link under them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the stacked row is a phone layout");
  await signIn(page, request, uniqueEmail(testInfo, "integrations-phone"), { look: "new" });
  await page.goto("/beta/developers/integrations");
  const rows = page.locator(".integrations-list li");
  await expect(rows.first()).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const boxes = await rows.evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = (selector) => node.querySelector(selector).getBoundingClientRect();
        const row = node.getBoundingClientRect();
        const text = box(".integrations-text");
        return {
          spare: row.right - text.right,
          under: box(".integrations-list-end").top - text.bottom,
          aligned: box(".integrations-list-end").left - text.left
        };
      })
    );
    for (const { spare, under, aligned } of boxes) {
      expect(Math.abs(spare), `text reaches the row's end at ${width}px`).toBeLessThanOrEqual(1);
      expect(under, `status sits under the text at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(Math.abs(aligned), `status lines up with the text at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});
