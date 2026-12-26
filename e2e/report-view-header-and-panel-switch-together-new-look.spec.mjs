import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @description Before the app loads, records on every animation frame which heading tops the report and which of its
 *   panels shows, so a frame where the two disagree can be found afterwards.
 * @param {import("@playwright/test").Page} page */
async function recordFrames(page) {
  await page.addInitScript(() => {
    /** @type {{ heading: string, panels: string[] }[]} */
    const frames = [];
    Object.defineProperty(window, "reportFrames", { value: frames });
    const visible = (/** @type {Element} */ element) => element.getClientRects().length > 0;
    const frame = () => {
      const header = document.querySelector(".report-header");
      const view = document.querySelector(".rr5-view-head h1, .rr5-view-head h2");
      const heading =
        view && visible(view) ? view.id.replace("report-view-", "") : header && visible(header) ? "report" : "";
      const panels = [...document.querySelectorAll("[id^='report-panel-']")]
        .filter((panel) => visible(panel))
        .map((panel) => panel.id.replace("report-panel-", ""));
      if (heading || panels.length) frames.push({ heading, panels });
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  });
}

const VIEWS = ["repair", "insights", "share"];

test("the report's header and the panel under it change in the same frame when a view opens or closes", async ({
  page,
  request
}, testInfo) => {
  await recordFrames(page);
  await busyReport(page, request, testInfo, "view-header-panel");
  const crumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "orbitbikes.example" });
  for (const [item, key] of [
    ["Repair board", "repair"],
    ["Insights", "insights"],
    ["Share and white-label", "share"]
  ]) {
    await reportMenu(page, item);
    await expect(page.locator(`#report-panel-${key}`)).toBeVisible();
    await crumb.click();
    await expect(page.locator(".report-header")).toBeVisible();
    await expect(page.locator("#report-panel-problems")).toBeVisible();
  }
  const frames = await page.evaluate(() => /** @type {any} */ (window).reportFrames.slice());
  const mismatched = frames.filter(
    (/** @type {{ heading: string, panels: string[] }} */ frame) =>
      frame.panels.length > 0 &&
      (VIEWS.includes(frame.heading)
        ? frame.panels.join() !== frame.heading
        : frame.panels.some((panel) => VIEWS.includes(panel)))
  );
  expect(mismatched, "frames where the heading and the panel belong to different views").toEqual([]);
});

test("switching views by Back, Forward or a hash link doesn't shift the page, and leaving a view lands on a visible tab where the report was left", async ({
  page,
  request
}, testInfo) => {
  await page.addInitScript(() => {
    const shifts = { total: 0 };
    Object.defineProperty(window, "layoutShift", { value: shifts });
    new PerformanceObserver((list) => {
      for (const entry of /** @type {any[]} */ (list.getEntries()))
        if (!entry.hadRecentInput) shifts.total += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await busyReport(page, request, testInfo, "view-switch-no-shift");
  await page.waitForLoadState("networkidle");
  const shift = async (/** @type {() => Promise<unknown>} */ step) => {
    await page.evaluate(() => {
      /** @type {any} */ (window).layoutShift.total = 0;
    });
    await step();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.requestIdleCallback(resolve)))
        )
    );
    return page.evaluate(() => /** @type {any} */ (window).layoutShift.total);
  };
  const repair = page.getByRole("heading", { level: 1, name: "Repair board", exact: true });
  const header = page.locator(".report-header");

  await header.getByLabel("More actions").click();
  const left = await page.evaluate(() => window.scrollY);
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
  await expect(repair).toBeFocused();

  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "orbitbikes.example" }).click();
  const toFix = page.getByRole("tab", { name: /^To fix/, selected: true });
  await expect(toFix).toBeFocused();
  await expect(toFix, "the focused tab is on screen").toBeInViewport();
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - left),
    "the report keeps where it was left"
  ).toBeLessThan(8);

  expect(
    await shift(async () => {
      await page.goForward();
      await expect(repair).toBeVisible();
    }),
    "layout shift going forward into the board"
  ).toBeLessThan(0.05);
  expect(
    await shift(async () => {
      await page.goBack();
      await expect(header).toBeVisible();
    }),
    "layout shift going back to the report"
  ).toBeLessThan(0.05);
  await expect(toFix, "Back to the report lands on its tab").toBeFocused();
  expect(
    await shift(async () => {
      await page.evaluate(() => {
        window.location.hash = "share";
      });
      await expect(page.getByRole("heading", { level: 1, name: "Share and white-label", exact: true })).toBeVisible();
    }),
    "layout shift following a hash link to Share"
  ).toBeLessThan(0.05);
});
