import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look sidebar rows sit 30 to 32 apart with 18px icons, as in Stripe", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a phone has the tab bar, not the sidebar");
  await signIn(page, request, uniqueEmail(testInfo, "sidebar"), { look: "new" });
  await page.goto("/beta");
  const nav = page.getByRole("navigation", { name: "App" });
  await expect(nav).toBeVisible();
  const rows = await nav.getByRole("link").evaluateAll((links) =>
    links.slice(0, 3).map((link) => ({
      top: link.getBoundingClientRect().top,
      icon: Math.round(link.querySelector("svg").getBoundingClientRect().width)
    }))
  );
  for (const row of rows) expect(row.icon).toBe(18);
  const gap = Math.round(rows[1].top - rows[0].top);
  expect(gap).toBeGreaterThanOrEqual(30);
  expect(gap).toBeLessThanOrEqual(32);
});
