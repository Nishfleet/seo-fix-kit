import { expect, test } from "./fixtures.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page waits until the page has been idle for a moment, the way a person
 *   reading the report leaves it before opening another view */
async function idle(page) {
  const idleCallback = () => page.evaluate(() => new Promise((resolve) => window.requestIdleCallback(resolve)));
  await page.waitForLoadState("networkidle");
  await idleCallback();
  await page.waitForLoadState("networkidle");
  await idleCallback();
}

/** @description Opens a view and records, every frame for a second and a half from the frame it shows, its height and where each of
 * its blocks sits on the page, so anything that arrives or grows after the view appears is caught, on screen or below
 * the fold, input or not.
 * @param {import("@playwright/test").Page} page @param {string} name @param {() => Promise<void>} open
 */
async function framesWhileOpening(page, name, open) {
  const frames = page.evaluate(
    (id) =>
      new Promise((resolve) => {
        /** @type {{ height: number, blocks: string[] }[]} */
        const seen = [];
        let shownAt = 0;
        const frame = () => {
          const panel = document.getElementById(id);
          if (panel && !panel.hidden) {
            shownAt ||= performance.now();
            const blocks = [...panel.querySelectorAll(":scope > *, :scope > * > *")].map((block) => {
              const box = block.getBoundingClientRect();
              const name = String(block.className || block.tagName.toLowerCase()).split(" ")[0];
              return `${name} at ${Math.round(box.top + window.scrollY)}, ${Math.round(box.height)} tall`;
            });
            seen.push({ height: Math.round(panel.getBoundingClientRect().height), blocks });
          }
          if (!shownAt || performance.now() - shownAt < 1500) window.requestAnimationFrame(frame);
          else resolve(seen);
        };
        window.requestAnimationFrame(frame);
      }),
    `report-panel-${name}`
  );
  await open();
  return /** @type {Promise<{ height: number, blocks: string[] }[]>} */ (frames);
}

/** @param {{ height: number, blocks: string[] }[]} frames @returns {string[]} each block that changed from one frame to
 *   the next, as it was and as it became */
const changes = (frames) =>
  frames.flatMap((frame, index) => {
    if (index === 0) return [];
    const before = frames[index - 1].blocks;
    return frame.blocks
      .map((block, at) => (block === before[at] ? "" : `${before[at] || "nothing"} → ${block}`))
      .filter(Boolean)
      .slice(0, 3);
  });

test("each report view opened after the page goes idle draws complete in its first frame: nothing arrives or moves inside it", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "views-complete");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
  await idle(page);

  for (const [item, name] of [
    ["Repair board", "repair"],
    ["Insights", "insights"],
    ["Share and white-label", "share"]
  ]) {
    const frames = await framesWhileOpening(page, name, () => reportMenu(page, item));
    expect(frames.length, `${item} was sampled while it showed`).toBeGreaterThan(20);
    expect(changes(frames), `${item}: blocks that moved or grew after the first frame`).toEqual([]);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "orbitbikes.example" })
      .click();
    await expect(page.getByRole("tab", { name: /To fix/, selected: true })).toBeVisible();
    await idle(page);
  }

  const history = await framesWhileOpening(page, "history", () => page.getByRole("tab", { name: "History" }).click());
  expect(changes(history), "History: blocks that moved or grew after the first frame").toEqual([]);
  await expect(page.locator("#report-panel-history").getByText("Loading score history")).toHaveCount(0);
});
