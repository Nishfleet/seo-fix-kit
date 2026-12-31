import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle } from "./layout-shift.mjs";

/** @description Names every pair of painted bars in a loading shape that lie over each other.
 * @param {HTMLElement[]} cards */
const overlapping = (cards) =>
  cards.flatMap((card) => {
    const bars = [...card.querySelectorAll("*")].filter((node) => {
      const style = window.getComputedStyle(node);
      const painted = style.backgroundColor !== "rgba(0, 0, 0, 0)";
      return painted && node.checkVisibility({ visibilityProperty: true }) && node.getClientRects().length > 0;
    });
    const name = (node) => `${node.tagName.toLowerCase()}.${node.getAttribute("class") || ""}`;
    return bars.flatMap((first, index) =>
      bars.slice(index + 1).flatMap((second) => {
        if (first.matches("table, [role=table], [role=row]") || second.matches("[role=row]")) return [];
        const [a, b] = [first.getBoundingClientRect(), second.getBoundingClientRect()];
        const over = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return over > 1 && down > 1 ? [`${name(first)} over ${name(second)}`] : [];
      })
    );
  });

for (const [tab, held] of [
  ["security", "**/api/account/security"],
  ["privacy", "**/api/account/search-term-sharing"]
]) {
  test(`in the new look the ${tab} loading shape draws every field as one bar, with no bar over another`, async ({
    page,
    request
  }, testInfo) => {
    await signIn(page, request, uniqueEmail(testInfo, `bars-${tab}`), { look: "new" });
    const release = await holdRequests(page, held);
    await page.goto(`/beta/settings/${tab}?look=new`);
    const shapes = page.locator("#settings-panel > .app-card.nl-ghost");
    await expect(shapes.first().locator("h2")).toBeAttached();
    await settle(page);
    if (tab === "security") {
      const field = shapes.locator("input[type=email]");
      await expect(field).toBeVisible();
      await expect(field).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    await expect.poll(() => shapes.evaluateAll(overlapping)).toEqual([]);
    await expect(shapes.locator(".help-link:visible")).toHaveCount(0);
    release();
    await expect(shapes).toHaveCount(0);
  });
}
