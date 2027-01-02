import { expect, test } from "./fixtures.mjs";

const VIEWPORTS = [
  [1440, 900],
  [1440, 500],
  [1024, 800],
  [1001, 640]
];

const lost = (page) =>
  page.evaluate(() => {
    const nav = document.querySelector("main .side-api");
    const onScreen = (element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return box.height > 0 && element.contains(hit);
    };
    const wanted = {
      "find box": nav.querySelector(".list-filter input"),
      "start here": nav.querySelector("a[href='#start']")
    };
    const current = nav.querySelector("a[aria-current]");
    const group = current?.closest("details");
    if (current) wanted["current item"] = group && !group.open ? group.firstElementChild : current;
    if (group) wanted["current group"] = group.firstElementChild;
    return Object.entries(wanted)
      .filter(([, element]) => !onScreen(element))
      .map(([name]) => name);
  });

const scrollSidebar = (page, to) =>
  page.evaluate((where) => {
    for (const box of document.querySelectorAll("main .side-api, main .side-api .api-groups"))
      box.scrollTop = where === "end" ? box.scrollHeight : 0;
  }, to);

const pinned = async (page) => {
  const box = page.getByRole("searchbox", { name: "Find an endpoint" });
  await expect(box).toBeInViewport({ ratio: 1 });
  await expect(page.locator("main .side-api a[href='#start']")).toBeInViewport({ ratio: 1 });
};

for (const [width, height] of VIEWPORTS) {
  test.describe(`API reference sidebar at ${width} by ${height}`, () => {
    test.beforeEach(async ({ page, isMobile }) => {
      test.skip(isMobile, "the widths with a sidebar are set here");
      await page.setViewportSize({ width, height });
    });

    for (const id of ["getLinkProfile", "listLookerRankingRows"]) {
      test(`opening the address of ${id} keeps the find box, Start here and the current group on screen`, async ({
        page
      }) => {
        await page.goto(`/docs/api?look=new#${id}`);
        await expect(page.locator(`main .side-api a[href='#${id}']`)).toHaveAttribute("aria-current", "true");
        await expect.poll(() => lost(page)).toEqual([]);
        await scrollSidebar(page, "end");
        await pinned(page);
        await scrollSidebar(page, "start");
        await pinned(page);
      });
    }

    test("each group and its first and last endpoint address keep the find box and its own entry on screen", async ({
      page
    }) => {
      test.slow();
      await page.goto("/docs/api?look=new");
      await expect(page.locator("main .side-api .list-filter")).toHaveClass(/is-wired/);
      const ids = await page.locator("main section[id^='tag-']").evaluateAll((groups) =>
        groups.flatMap((group) => {
          const ops = [...group.querySelectorAll("article.api-op")].map((op) => op.id);
          return [...new Set([group.id, ops[0], ops.at(-1)])].filter(Boolean);
        })
      );
      expect(ids.length).toBeGreaterThan(30);
      for (const id of ids) {
        await page.evaluate((target) => (window.location.hash = target), id);
        await expect.poll(() => lost(page), id).toEqual([]);
      }
    });

    test("typing after the endpoint list has scrolled shows the matches from the top", async ({ page }) => {
      await page.goto("/docs/api?look=new");
      await expect(page.locator("main .side-api .list-filter")).toHaveClass(/is-wired/);
      await page.evaluate(() => (window.location.hash = "getLinkProfile"));
      await scrollSidebar(page, "end");
      await page.getByRole("searchbox", { name: "Find an endpoint" }).fill("audit");
      await expect(page.locator("main .side-api .api-groups details:visible > summary").first()).toBeInViewport();
    });
  });
}
