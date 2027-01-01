import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const linesOf = (text) => {
  const walker = document.createTreeWalker(document.querySelector("main"), window.NodeFilter.SHOW_TEXT);
  const lines = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.textContent.indexOf(text);
    if (at === -1 || !node.parentElement.offsetParent) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + text.length);
    lines.push(new Set([...range.getClientRects()].map((box) => Math.round(box.y))).size);
  }
  return lines;
};

for (const path of ["/glossary", "/glossary/url-parameters", "/glossary/canonical-tag"])
  test(`a query string on ${path} never wraps apart on a phone`, async ({ page }) => {
    for (let width = 320; width <= 430; width += 10) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${path}?look=new`);
      for (const query of ["?sort=price", "?utm_source=news"]) {
        const lines = await page.evaluate(linesOf, query);
        expect(lines.length, query).toBeGreaterThan(0);
        expect(lines, `${query} at ${width}`).toEqual(lines.map(() => 1));
      }
    }
  });

for (const slug of ["site-migration-redirect-map", "technical-seo-checklist"])
  test(`the ${slug} template preview shows every URL whole on a narrow phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`/templates/${slug}?look=new`);
    const preview = page.locator("main .csv-wrap");
    await expect(preview).toBeVisible();
    expect(await preview.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    const cut = await preview.evaluate((node) => {
      const edge = node.getBoundingClientRect().right;
      return [...node.querySelectorAll("tbody td")]
        .filter((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return [...range.getClientRects()].some((box) => box.right > edge + 1);
        })
        .map((cell) => cell.textContent);
    });
    expect(cut).toEqual([]);
  });
