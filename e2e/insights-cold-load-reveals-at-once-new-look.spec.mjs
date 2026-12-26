import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("a cold load of Insights holds its loading shape until every panel can draw, then shows them all in one frame", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "insights-cold");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.addInitScript(() => {
    /** @type {{ loading: boolean, content: number }[]} */
    const frames = [];
    Object.defineProperty(window, "insightFrames", { value: frames });
    const frame = () => {
      const heading = [...document.querySelectorAll("h1")].some((title) => title.textContent === "Insights");
      if (heading) {
        const panel = document.getElementById("report-panel-insights");
        const loading = Boolean(document.querySelector(".nl-skel-view, .nl-skel-insights"));
        const content = panel && !panel.hidden && !loading ? Math.round(panel.getBoundingClientRect().height) : 0;
        frames.push({ loading, content });
      }
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  });
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  await expect(page.locator("#report-panel-insights section:visible").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  const frames = await page.evaluate(() => /** @type {any} */ (window).insightFrames.slice());

  const shown = frames.findIndex((frame) => frame.content > 0);
  expect(shown, "the panels showed").toBeGreaterThan(-1);
  const blank = frames.slice(0, shown).filter((frame) => !frame.loading);
  expect(blank, "frames under the heading with neither the loading shape nor the panels").toEqual([]);
  const heights = [...new Set(frames.slice(shown).map((frame) => frame.content))];
  expect(heights, "the panels arrive together and keep their height").toHaveLength(1);
});
