import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look at 900px the report Pages table drops Words to fit: no column passes its right edge and the header still sticks", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones show the pages as cards, with no header row");
  await page.setViewportSize({ width: 900, height: 900 });
  const email = uniqueEmail(testInfo, "pages-fit");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 53, busy: true, reportUrl: "https://pages-fit.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const table = page.getByRole("table", { name: "Crawled pages" });
  const head = table.locator(".page-table-head");
  await expect(head).toBeVisible();
  const overrun = () =>
    table.evaluate((node) => {
      const edge = node.getBoundingClientRect().right;
      const rows = [...node.querySelectorAll(".page-table-row")].slice(0, 4);
      const cells = rows.flatMap((row) => [...row.children]);
      return Math.max(...cells.map((cell) => cell.getBoundingClientRect().right - edge));
    });
  await expect.poll(overrun, { message: "every column ends inside the table" }).toBeLessThanOrEqual(0.5);
  await expect(head.getByRole("columnheader", { name: "Words" })).toHaveCount(0);
  await expect(page.locator("#page-table-order")).toContainText("Hidden to fit this width: Words.");

  const rows = table.locator(".page-table-row:not(.page-table-head)");
  await expect(rows).toHaveCount(25);
  await rows.nth(20).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  const bar = page.locator(".nl-topbar");
  await expect
    .poll(
      async () => {
        const [top, box] = await Promise.all([bar.boundingBox(), head.boundingBox()]);
        return Math.abs(box.y - (top.y + top.height));
      },
      { message: "the header row sits right under the top bar" }
    )
    .toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(head.getByRole("columnheader", { name: "Words" }), "Words comes back when there is room").toBeVisible();
});

test("in the new look at 900px the Reports and Clients lists fit their column with no sideways scroll and no cut cell", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones show these lists as narrow tables");
  await page.setViewportSize({ width: 900, height: 900 });
  const email = uniqueEmail(testInfo, "lists-fit");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "fernway-supply.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 71, reportUrl: "https://fernway-supply.example/" }
  });
  const fit = (wrap) =>
    wrap.evaluate((node) => {
      const page = node.closest(".app-page").getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const cut = [...node.querySelectorAll("th, td")].filter((cell) => cell.scrollWidth > cell.clientWidth + 1);
      return {
        scrolls: node.scrollWidth > node.clientWidth + 1,
        past: box.right > page.right + 0.5,
        cut: cut.map((cell) => cell.textContent.trim())
      };
    });
  const fits = { scrolls: false, past: false, cut: [] };

  await page.goto("/beta/reports");
  const reports = page.locator(".rl-scroll");
  await expect(reports).toContainText("fernway-supply.example");
  await expect.poll(() => fit(reports)).toEqual(fits);
  await expect(page.getByRole("link", { name: "Run an audit" })).toBeInViewport({ ratio: 1 });

  await page.goto("/beta/agency");
  const clients = page.locator(".agency-nl-scroll").first();
  await expect(clients).toContainText("fernway-supply.example");
  await expect.poll(() => fit(clients)).toEqual(fits);
  await expect(clients.getByRole("columnheader", { name: "Portal" })).toBeVisible();
});
