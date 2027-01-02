import { expect, test } from "./fixtures.mjs";

const open = async (page, path, width, height = 800) => {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}?look=new`);
  await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
};

test.use({ bypassCSP: true });

for (const path of ["/wordpress-seo-audit", "/docs/ai-search-history", "/docs/microsoft-clarity"]) {
  test(`a query string on ${path} is never broken over two lines`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the widths are set here, so one project covers them");
    for (const width of [320, 390]) {
      await open(page, path, width);
      const found = await page.locator("main").evaluate((main) => {
        const queries = [];
        const walker = document.createTreeWalker(main, window.NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement.closest("pre, script, style")) continue;
          for (const match of node.data.matchAll(/\?[a-z_]+=[\w-]*/g)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            const tops = [...range.getClientRects()].map((rect) => Math.round(rect.top));
            queries.push({ text: match[0], lines: tops.length ? Math.max(...tops) - Math.min(...tops) : 0 });
          }
        }
        return queries;
      });
      expect(found.length, `${path} names a query string`).toBeGreaterThan(0);
      expect(
        found.filter((query) => query.lines > 4),
        `at ${width}`
      ).toEqual([]);
    }
  });
}

test("a text template preview wraps its lines, ends on a whole one and says the download has it all", async ({
  page,
  isMobile
}) => {
  test.skip(isMobile, "the widths are set here, so one project covers them");
  for (const width of [320, 1440]) {
    await open(page, "/templates/seo-audit-report", width);
    const preview = page.locator("main pre.growth-preview");
    const box = await preview.evaluate((pre) => {
      const style = getComputedStyle(pre);
      return {
        sideways: pre.scrollWidth - pre.clientWidth,
        lines: (pre.clientHeight - parseFloat(style.paddingTop)) / parseFloat(style.lineHeight),
        fade: getComputedStyle(pre, "::after").backgroundImage
      };
    });
    expect(box.sideways, `at ${width}`).toBeLessThanOrEqual(0);
    expect(Math.abs(box.lines - Math.round(box.lines)), `at ${width}`).toBeLessThan(0.05);
    expect(box.fade).toContain("linear-gradient");
    await expect(page.getByText("The download has the whole file.")).toBeVisible();
  }
});

/** @param {import("@playwright/test").Page} page @param {string} src how far the drawing sits in from each side */
const sideGutters = (page, src) =>
  page.evaluate(async (url) => {
    const image = new window.Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    let left = width;
    let right = -1;
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4;
        if (Math.min(data[at], data[at + 1], data[at + 2]) > 246) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    return { left, right: width - 1 - right, width };
  }, src);

test("feature screenshots for phones have the same gutter on both sides", async ({ page, isMobile }) => {
  test.skip(isMobile, "the pictures are the same for every project");
  await page.goto("/features?look=new");
  for (const name of ["ai-answer-tracking", "fix-pack"]) {
    const { left, right } = await sideGutters(page, `/features/${name}-phone.webp`);
    expect(Math.abs(left - right), `${name}: ${left} and ${right}`).toBeLessThanOrEqual(3);
  }
});

test("feature card art is drawn small enough to sit under its card's title", async ({ page, isMobile }) => {
  test.skip(isMobile, "the art is cropped this way on a wide screen");
  await open(page, "/features", 1440);
  for (const image of await page.locator("main .feature-list img").all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node) => (node.complete ? node.naturalWidth : 0))).toBeGreaterThan(0);
    const scale = await image.evaluate((node) => {
      const style = getComputedStyle(node);
      return (node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / node.offsetWidth;
    });
    expect(scale, await image.getAttribute("src")).toBeLessThan(0.82);
  }
});

test("on the narrowest phones each changelog week's squares take a row under its date and count", async ({
  page,
  isMobile
}) => {
  test.skip(isMobile, "the width is set here, so one project covers it");
  await open(page, "/changelog", 320, 700);
  const weeks = await page.locator("main .art-weeks li:not(.art-more):visible").evaluateAll((rows) =>
    rows.map((row) => {
      const [date, map, count] = [...row.children].map((child) => child.getBoundingClientRect());
      return {
        level: Math.abs(date.top - count.top) < 4,
        under: map.top >= date.bottom - 1,
        wide: map.width >= row.getBoundingClientRect().width - 1
      };
    })
  );
  expect(weeks.length).toBeGreaterThan(0);
  expect(weeks.filter((week) => !week.level || !week.under || !week.wide)).toEqual([]);
});
