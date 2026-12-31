import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("each integration's state and link sit on one line, with the links ending on one edge", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "integration-rows"), { look: "new" });
  await page.goto("/beta/developers/integrations?look=new");
  const rows = page.locator(".integrations-list li");
  await expect(rows.first()).toBeVisible();

  const ends = await rows.evaluateAll((items) =>
    items.map((item) => {
      const state = item.querySelector(".integrations-state").getBoundingClientRect();
      const link = item.querySelector(".integrations-list-end a").getBoundingClientRect();
      return {
        apart: Math.abs(state.top + state.height / 2 - (link.top + link.height / 2)),
        after: link.left - state.right,
        right: Math.round(link.right)
      };
    })
  );
  expect(ends.length).toBeGreaterThan(1);
  for (const end of ends) {
    expect(end.apart, "state and link share a line").toBeLessThan(4);
    expect(end.after, "the link follows the state").toBeGreaterThan(0);
  }
  if (!testInfo.project.name.includes("mobile"))
    expect(new Set(ends.map((end) => end.right)).size, "one right edge").toBe(1);
});
