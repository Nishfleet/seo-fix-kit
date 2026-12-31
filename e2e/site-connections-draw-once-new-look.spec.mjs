import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ reducedMotion: "reduce" });

/** @description Records, on every frame, each connection row drawn with its status label, so a test can tell whether the
 * list drew once with its labels or added a label, or a row, after its first draw. */
const watchRows = (/** @type {import("@playwright/test").Page} */ page) =>
  page.addInitScript(() => {
    const frames = [];
    Object.defineProperty(window, "rowFrames", { value: frames });
    const frame = () => {
      const drawn = [...document.querySelectorAll(".site-connection-row:not(.nl-ghost *)")]
        .filter((node) => node.getBoundingClientRect().height > 0)
        .map(
          (node) =>
            `${node.querySelector("strong")?.textContent}: ${node.querySelector(".site-source-state")?.textContent || ""}`
        );
      const last = frames.at(-1);
      if (!last || last.join("|") !== drawn.join("|")) frames.push(drawn);
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  });

test("in the new look site Connections draws its rows once, with their labels, so nothing moves while the labels load", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "connections-draw-once");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "connections-still.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, reportUrl: "https://connections-still.example/" }
  });
  await watchLayoutShifts(page);
  await watchRows(page);
  const release = await holdRequests(page, "**/api/callrail");
  await page.goto("/beta/sites/connections-still.example#connections");
  await expect(
    page.getByRole("heading", { name: "Traffic and speed" }).or(page.getByLabel("Loading connections"))
  ).toBeVisible();
  const answered = page.waitForResponse((response) => response.url().includes("/api/callrail"));
  release();
  await answered;
  await expect(page.getByLabel("Loading connections")).toHaveCount(0);
  await expect(page.locator(".site-connection-row .site-source-state").first()).toBeVisible();
  await settle(page);
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).rowFrames.at(-1)?.length)).toBeGreaterThan(0);
  const frames = /** @type {string[][]} */ (await page.evaluate(() => /** @type {any} */ (window).rowFrames));
  const final = frames.at(-1) || [];
  expect(
    frames.filter((drawn) => drawn.length && drawn.join("|") !== final.join("|")),
    "frames that drew the rows before all their labels"
  ).toEqual([]);
  expect(await shiftSinceStart(page), "nothing on the page moves while Connections loads").toBe(0);
});
