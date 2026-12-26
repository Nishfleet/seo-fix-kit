import { expect, test } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";
import { seed, signIn } from "./support/report-session.mjs";

const PHONES = [390, 360, 320];

/** @param {import("@playwright/test").Locator} box @returns {Promise<string[]>} what reaches past the box's own edges */
const spills = (box) =>
  box.evaluate((root) => {
    const { left, right } = root.getBoundingClientRect();
    return [...root.querySelectorAll("*")]
      .filter((node) => {
        const at = node.getBoundingClientRect();
        if (!node.checkVisibility() || node.closest(".sr-only, .nl-chart") || !at.width) return false;
        return at.right > right + 0.5 || at.left < left - 0.5;
      })
      .map((node) => `${node.tagName.toLowerCase()}.${node.getAttribute("class")} ${node.textContent.slice(0, 40)}`);
  });

test("the Competitors drawer keeps Export and every figure inside a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  await trackedSite(page, request, testInfo, "competitors-fit", {
    competitors: "Globex International Holdings, initech.io"
  });
  const drawer = await openView(page, "Competitors");
  await expect(drawer.getByRole("list", { name: "Share of voice" })).toBeVisible();
  for (const width of PHONES) {
    await page.setViewportSize({ width, height: 800 });
    await expect(drawer.getByRole("table").first()).toBeVisible();
    expect.soft(await spills(drawer), `at ${width}`).toEqual([]);
    expect
      .soft(
        await drawer.evaluate((root) =>
          [root, ...root.querySelectorAll("*")]
            .filter((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1)
            .filter((node) => ["auto", "scroll"].includes(getComputedStyle(node).overflowX))
            .map((node) => node.getAttribute("class"))
        ),
        `nothing pans sideways at ${width}`
      )
      .toEqual([]);
  }
  await page.screenshot({ path: testInfo.outputPath("competitors-320.png") });
});

test("Who gets named shows the site's own brand name whole on a 320 px phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  await trackedSite(page, request, testInfo, "named-fit", { host: "fernway-supply.example" });
  await page.setViewportSize({ width: 320, height: 800 });
  const own = page.getByRole("list", { name: "Who gets named" }).locator("li[data-brand] .aiv-nl-brand");
  await expect(own).toContainText("Fernway Supply");
  expect(await own.evaluate((name) => name.scrollWidth - name.clientWidth)).toBeLessThanOrEqual(0);
});

test("History keeps the Score and Change of every check on a 320 px phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  const email = await signIn(page, request, testInfo, "history-fit");
  const host = `history-fit-${Date.now()}.example`;
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  let id = "";
  for (const [at, score] of [61, 100, 53].entries()) {
    const busy = at > 0 ? { busy: true, busyDrop: { "Breadcrumb schema is invalid": 9999 } } : {};
    id = await seed(request, {
      ownerEmail: email,
      score,
      daysAgo: (2 - at) * 7 + 1,
      reportUrl: `https://${host}/`,
      ...busy
    });
  }
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("tab", { name: /^History/ }).click();
  const card = page.locator(".rnl-history");
  await expect(card.locator("tbody tr").first()).toBeVisible();
  for (const width of PHONES) {
    await page.setViewportSize({ width, height: 800 });
    await expect(card.getByRole("columnheader", { name: "Change" })).toBeVisible();
    expect.soft(await spills(card), `at ${width}`).toEqual([]);
    const clipped = await card.evaluate((root) => {
      const edge = document.documentElement.clientWidth;
      return [...root.querySelectorAll("thead th, tbody td")]
        .filter((cell) => cell.checkVisibility() && cell.getBoundingClientRect().right > edge)
        .map((cell) => cell.textContent);
    });
    expect.soft(clipped, `on screen at ${width}`).toEqual([]);
  }
  await page.screenshot({ path: testInfo.outputPath("history-320.png") });
});
