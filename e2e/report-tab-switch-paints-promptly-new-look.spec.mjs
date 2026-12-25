import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

/** @description Before the app loads, stands in for the React developer tools: React hands each committed tree to it, and
 * `window.reportPanelProps()` reads, for every component inside a report view, the props it last rendered with. A
 * component that renders again gets a new props object; one React skips keeps its old one.
 * @param {import("@playwright/test").Page} page
 */
async function watchReactCommits(page) {
  await page.addInitScript(() => {
    let root = null;
    const ids = new WeakMap();
    let next = 0;
    const idOf = (fiber) => {
      const known = ids.get(fiber) ?? (fiber.alternate && ids.get(fiber.alternate));
      if (known !== undefined) return known;
      next += 1;
      ids.set(fiber, next);
      return next;
    };
    Object.defineProperty(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
      value: {
        supportsFiber: true,
        renderers: new Map(),
        inject(renderer) {
          this.renderers.set(this.renderers.size + 1, renderer);
          return this.renderers.size;
        },
        onCommitFiberRoot(_, committed) {
          root = committed;
        },
        onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {},
        checkDCE() {}
      }
    });
    Object.defineProperty(window, "reportPanelProps", {
      value: () => {
        const props = new Map();
        const walk = (fiber, inPanel) => {
          for (let child = fiber; child; child = child.sibling) {
            const panel = inPanel || String(child.stateNode?.id || "").startsWith("report-panel-");
            if (panel && typeof child.type !== "string" && child.type) props.set(idOf(child), child.memoizedProps);
            if (child.child) walk(child.child, panel);
          }
        };
        if (root) walk(root.current, false);
        return props;
      }
    });
  });
}

/** @param {import("@playwright/test").Page} page */
const idle = async (page) => {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => new Promise((resolve) => window.requestIdleCallback(resolve)));
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => new Promise((resolve) => window.requestIdleCallback(resolve)));
};

test("switching report tabs leaves each view's components as they were and paints the next tab promptly", async ({
  page,
  request
}, testInfo) => {
  await watchReactCommits(page);
  await page.addInitScript(() => {
    /** @type {{ name: string, duration: number }[]} */
    const events = [];
    Object.defineProperty(window, "inputEvents", { value: events });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) events.push({ name: entry.name, duration: entry.duration });
    }).observe({ type: "event", durationThreshold: 16, buffered: true });
  });
  await busyReport(page, request, testInfo, "tab-switch-paint");
  await idle(page);

  for (const name of ["Fixed", "Pages", "History", "To fix"]) {
    await page.evaluate(() => {
      /** @type {any} */ (window).before = /** @type {any} */ (window).reportPanelProps();
      /** @type {any} */ (window).inputEvents.splice(0);
    });
    const tab = page.getByRole("tab", { name: new RegExp(`^${name}`) });
    await tab.click();
    await expect(page.getByRole("tab", { name: new RegExp(`^${name}`), selected: true })).toBeVisible();
    await idle(page);
    const { rendered, slowest } = await page.evaluate(() => {
      const before = /** @type {any} */ (window).before;
      const after = /** @type {any} */ (window).reportPanelProps();
      const clicks = /** @type {any} */ (window).inputEvents.filter((entry) =>
        ["pointerdown", "pointerup", "mousedown", "mouseup", "click"].includes(entry.name)
      );
      return {
        rendered: [...after].filter(([id, props]) => before.has(id) && before.get(id) !== props).length,
        slowest: Math.max(0, ...clicks.map((entry) => entry.duration))
      };
    });
    expect(rendered, `components inside the views that rendered again on the switch to ${name}`).toBeLessThan(10);
    expect(slowest, `input to next paint on the switch to ${name}, in ms`).toBeLessThan(200);
  }
});
