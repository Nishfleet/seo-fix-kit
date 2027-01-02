import { expect, test } from "./fixtures.mjs";

test("a stretched row link never covers a row with more than one link or a link inside prose", async ({
  browser,
  request
}) => {
  test.setTimeout(240_000);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
  expect(paths).toEqual(expect.arrayContaining(["/checks", "/blog", "/security", "/best-seo-tools-for-agencies"]));

  const { viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({ viewport, isMobile, hasTouch, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/?look=new");

  const wrong = [];
  const stretched = new Set();
  for (const path of paths) {
    await page.goto(path, { waitUntil: "load" });
    const found = await page.evaluate(() => {
      for (const details of document.querySelectorAll("main details")) details.open = true;
      const inside = (link, x, y) =>
        [...link.getClientRects()].some(
          (box) => x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 8 && y <= box.bottom + 8
        );
      const inProse = (link) =>
        [...link.parentElement.childNodes].some((node) => node.nodeName === "#text" && node.data.trim());
      const label = (node) => node.textContent.trim().replace(/\s+/g, " ").slice(0, 60);
      const covered = new Set();
      const blocked = new Set();
      for (const row of document.querySelectorAll("main li")) {
        if (!row.querySelector("a") || !row.getClientRects().length) continue;
        row.scrollIntoView({ block: "center", behavior: "instant" });
        const box = row.getBoundingClientRect();
        for (const across of [0.02, 0.25, 0.5, 0.75, 0.98]) {
          for (let y = box.top + 3; y < box.bottom - 2; y += 12) {
            const x = box.left + box.width * across;
            const link = document.elementFromPoint(x, y)?.closest("main li a");
            if (link && !inside(link, x, y)) covered.add(link);
          }
        }
        for (const link of row.querySelectorAll("a")) {
          const [first] = link.getClientRects();
          if (!first) continue;
          const hit = document.elementFromPoint(first.left + first.width / 2, first.top + first.height / 2);
          const other = hit?.closest("main a");
          if (other && other !== link && other.closest("ul, ol") === link.closest("ul, ol"))
            blocked.add(`"${label(link)}" is covered by "${label(other)}"`);
        }
      }
      return {
        covered: covered.size,
        wrong: [...covered]
          .filter((link) => link.closest("li").querySelectorAll("a").length > 1 || inProse(link))
          .map((link) => `row "${label(link.closest("li"))}" is covered by "${label(link)}"`)
          .concat([...blocked])
      };
    });
    if (found.covered) stretched.add(path);
    wrong.push(...found.wrong.map((problem) => `${path}: ${problem}`));
  }
  await context.close();

  expect(wrong).toEqual([]);
  expect([...stretched]).toEqual(expect.arrayContaining(["/checks", "/blog", "/docs", "/issues", "/roadmap"]));
});

for (const list of [
  { path: "/best-seo-tools-for-agencies", rows: "#sources .check-list a" },
  { path: "/rendered-vs-static-seo-audit", rows: "main details .check-list a" }
]) {
  test(`every source link on ${list.path} opens its own address when clicked`, async ({ page, context, baseURL }) => {
    await context.route(
      (url) => url.origin !== new URL(baseURL).origin,
      (route) => route.fulfill({ contentType: "text/html", body: "<title>elsewhere</title>" })
    );
    await page.goto(`${list.path}?look=new`);
    const links = page.locator(list.rows);
    const count = await links.count();
    expect(count).toBeGreaterThan(2);
    for (let index = 0; index < count; index += 1) {
      await page.goto(list.path);
      await page.evaluate(() => {
        for (const details of document.querySelectorAll("main details")) details.open = true;
      });
      const link = links.nth(index);
      const href = await link.evaluate((node) => node.href);
      const opened = context.waitForEvent("request", (sent) => sent.isNavigationRequest());
      await link.click({ timeout: 5_000 });
      expect((await opened).url()).toBe(href);
      for (const other of context.pages().slice(1)) await other.close();
    }
  });
}
