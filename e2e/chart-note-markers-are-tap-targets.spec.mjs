import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

async function siteWithNearNotes(page, request, email, look) {
  await signIn(page, request, email, look ? { look } : {});
  for (const [score, ago] of [
    [40, 30],
    [48, 20],
    [55, 0]
  ])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo: ago } });
  for (const [ago, text] of [
    [10, "Launched the new homepage"],
    [9, "Moved the blog"],
    [8, "Fixed the sitemap"]
  ]) {
    const saved = await page.request.post("/api/sites/acme-widgets.example/notes", {
      data: { day: daysAgo(ago), text }
    });
    expect(saved.status()).toBe(201);
  }
}

async function expectSeparateTargets(page, layer) {
  const markers = layer.locator(".chart-note button");
  await expect(markers.first()).toBeVisible();
  const names = (await markers.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label"))))
    .join("; ")
    .split("; ");
  for (const text of ["Launched the new homepage", "Moved the blog", "Fixed the sitemap"])
    expect(
      names.some((name) => name.endsWith(text)),
      `${text} has a marker`
    ).toBe(true);
  const target = await page.evaluate(() => (window.matchMedia("(pointer: coarse)").matches ? 44 : 24));
  const boxes = await markers.evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      const dot = /** @type {HTMLElement} */ (button.firstElementChild).getBoundingClientRect();
      return { width: box.width, height: box.height, middle: box.left + box.width / 2, dot: dot.height };
    })
  );
  const dot = await layer.evaluate((node) => (node.closest(".spark-notes") ? 14 : 18));
  for (const box of boxes) {
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(target);
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(target);
    expect(Math.round(box.dot)).toBe(dot);
  }
  const middles = boxes.map((box) => box.middle).sort((a, b) => a - b);
  for (let index = 1; index < middles.length; index += 1)
    expect(middles[index] - middles[index - 1], "markers sit one target apart").toBeGreaterThanOrEqual(target - 0.5);
}

test("chart note markers on a site's score chart are each their own tap target, with near notes sharing one", async ({
  page,
  request
}, testInfo) => {
  await siteWithNearNotes(page, request, uniqueEmail(testInfo, "note-targets"), "new");
  await page.goto("/beta/sites/acme-widgets.example?look=new");
  const chart = page.locator(".nl-chart");
  await expect(chart.getByRole("slider", { name: "Score at each check" })).toBeVisible();
  await expectSeparateTargets(page, chart.locator(".chart-notes-layer"));
});

test("chart note markers on the old look's score sparkline are each their own tap target @old-look", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the old look hides the sparkline's markers on phones");
  await siteWithNearNotes(page, request, uniqueEmail(testInfo, "note-targets-old"));
  await page.goto("/beta/sites/acme-widgets.example");
  await expectSeparateTargets(page, page.locator(".spark-notes .chart-notes-layer"));
});
