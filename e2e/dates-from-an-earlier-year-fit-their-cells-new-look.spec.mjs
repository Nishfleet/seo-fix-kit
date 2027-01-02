import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

const DAY_MS = 86_400_000;

async function ageEveryDate(page, day) {
  await page.route("**/api/**", async (route) => {
    const response = await route.fetch();
    if (!/json/.test(response.headers()["content-type"] || "")) return route.fulfill({ response });
    const body = (await response.text()).replace(
      /\b20\d\d-\d\d-\d\d(T[\d:.]+Z)?/g,
      (_, time) => `${day}${time ? "T22:48:00.000Z" : ""}`
    );
    return route.fulfill({ response, body });
  });
}

const datesCut = (page, year) =>
  page.evaluate((year) => {
    const date = new RegExp(`\\d{1,2}\\s[A-Z][a-z]{2}\\s${year}`);
    const walker = document.createTreeWalker(document.body, window.NodeFilter.SHOW_TEXT);
    let seen = 0;
    const cut = [];
    for (let node; (node = walker.nextNode());) {
      const parent = node.parentElement;
      if (!date.test(node.textContent) || !parent.closest("td") || !parent.checkVisibility()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
      if (!rects.length) continue;
      seen += 1;
      const left = Math.min(...rects.map((rect) => rect.left));
      const right = Math.max(...rects.map((rect) => rect.right));
      for (let box = parent; box; box = box.parentElement) {
        if (!box.matches("td") && getComputedStyle(box).overflowX === "visible") continue;
        const edge = box.getBoundingClientRect();
        if (left >= edge.left - 0.5 && right <= Math.min(edge.right, window.innerWidth) + 0.5) continue;
        cut.push(`${node.textContent} in ${box.tagName}.${box.className}`);
        break;
      }
    }
    return { seen, cut };
  }, year);

test("in the new look a date from an earlier year is whole in every list's date cell", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "old-dates");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  let id;
  for (const daysAgo of [8, 1])
    ({ id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, daysAgo } })).json());
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, withPayment: true } });
  const made = await page.request.post(`/api/reports/${id}/proposals`, {
    data: {
      title: "Technical SEO repair plan",
      clientName: "Bright Smile Family Dental",
      price: 1200,
      currency: "USD",
      billing: "month",
      nextStepOn: new Date(Date.now() + 7 * DAY_MS).toISOString().slice(0, 10)
    }
  });
  expect(made.ok()).toBe(true);
  const year = new Date().getUTCFullYear() - 1;
  await ageEveryDate(page, `${year}-05-30`);

  const lists = [
    "/beta/reports",
    "/beta/reports?tab=fixes",
    "/beta/sites/acme-widgets.example#reports",
    ...(isMobile ? [] : ["/beta/agency", "/beta/agency?tab=proposals"])
  ];
  for (const width of isMobile ? [320, 390] : [641, 861, 1200, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of lists) {
      await page.goto(path);
      await expect.poll(async () => (await datesCut(page, year)).seen, `${path} at ${width}`).toBeGreaterThan(0);
      expect((await datesCut(page, year)).cut, `${path} at ${width}`).toEqual([]);
    }
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
