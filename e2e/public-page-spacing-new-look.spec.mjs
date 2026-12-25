import { expect, test } from "./fixtures.mjs";

test.describe("public page spacing in the new look", () => {
  test.use({ allowFailedRequests: true });
  test.beforeEach(async ({ context, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  });

  const left = (page, selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => node.getBoundingClientRect().left);

  for (const [width, expected] of [
    [820, 41],
    [1024, 51],
    [1280, 72],
    [1440, 152]
  ]) {
    test(`at ${width}px the side margin grows with the window and the header, heading and footer line up`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/pricing", "/security", "/issues/broken-links"]) {
        await page.goto(path);
        const brand = await left(page, ".site-header .brand");
        expect(Math.abs(brand - expected), path).toBeLessThanOrEqual(1);
        expect(Math.abs((await left(page, "main h1")) - brand), path).toBeLessThanOrEqual(1);
        expect(Math.abs((await left(page, ".site-foot .brand")) - brand), path).toBeLessThanOrEqual(1);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, path).toBeLessThanOrEqual(0);
      }
    });
  }

  test("the security page lists its sections beside the text on a wide screen, and each entry jumps to its section", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/security");
    const toc = page.locator("main nav.legal-toc[aria-label='On this page']");
    await expect(toc).toBeVisible();
    const headings = page.locator("main .legal-body h2");
    const links = toc.locator("a");
    await expect(links).toHaveCount(await headings.count());
    expect(await links.count()).toBeGreaterThanOrEqual(6);
    const column = await page.locator("main .legal-body").boundingBox();
    const side = await toc.boundingBox();
    expect(side.x).toBeGreaterThan(column.x + column.width);
    const startOf = () =>
      page.evaluate(() => {
        const list = document.querySelector("main nav.legal-toc").getBoundingClientRect().top;
        const eyebrow = document.querySelector("main .eyebrow").getBoundingClientRect().top;
        return Math.round(list - eyebrow);
      });
    const securityStart = await startOf();
    await page.goto("/terms");
    const termsStart = await startOf();
    expect(
      Math.abs(securityStart - termsStart),
      "the list starts level with the heading, as on the terms"
    ).toBeLessThanOrEqual(2);
    await page.goto("/security");
    const last = links.last();
    const target = (await last.getAttribute("href")).slice(1);
    await last.click();
    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(toc).toBeHidden();
  });

  test("the header shows the same icon-only Menu button, named Menu, at every phone and tablet width", async ({
    page
  }) => {
    const sizes = [];
    for (const width of [320, 390, 820, 960]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/pricing");
      const menu = page.locator(".site-header .site-menu-button");
      await expect(menu, `${width}px`).toBeVisible();
      await expect(menu, `${width}px`).toHaveAccessibleName("Menu");
      const box = await menu.boundingBox();
      expect(box.x + box.width, `${width}px`).toBeLessThanOrEqual(width);
      sizes.push(Math.round(box.width));
    }
    expect(new Set(sizes).size, `widths ${sizes.join(", ")}`).toBe(1);
  });

  for (const width of [320, 390]) {
    test(`at ${width}px no line of a dot-separated link list starts or ends with a dot`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/checks", "/vs/screaming-frog"]) {
        await page.goto(path);
        for (const paragraph of await page.locator("main p.dot-links").all()) {
          const shot = await paragraph.screenshot({ scale: "css" });
          const stray = await paragraph.evaluate(async (node, png) => {
            const image = document.createElement("img");
            image.src = `data:image/png;base64,${png}`;
            await image.decode();
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            const paint = canvas.getContext("2d", { willReadFrequently: true });
            paint.drawImage(image, 0, 0);
            const { data } = paint.getImageData(0, 0, image.width, image.height);
            const ground = data.slice(0, 3);
            const inked = (x0, x1, y0, y1) => {
              for (let y = Math.max(0, Math.round(y0)); y < Math.min(image.height, Math.round(y1)); y += 1)
                for (let x = Math.max(0, Math.round(x0)); x < Math.min(image.width, Math.round(x1)); x += 1) {
                  const at = (y * image.width + x) * 4;
                  if (Math.max(...[0, 1, 2].map((c) => Math.abs(data[at + c] - ground[c]))) > 60) return true;
                }
              return false;
            };
            const frame = node.getBoundingClientRect();
            const rows = [];
            for (const link of node.querySelectorAll("a")) {
              const range = document.createRange();
              range.selectNodeContents(link);
              const ink = range.getClientRects()[0];
              const item = {
                text: link.textContent,
                left: ink.left - frame.left,
                right: ink.right - frame.left,
                top: ink.top - frame.top,
                bottom: ink.bottom - frame.top
              };
              const row = rows.find((items) => Math.abs(items[0].top - item.top) < 4);
              if (row) row.push(item);
              else rows.push([item]);
            }
            const lead = node.textContent.split(rows[0][0].text)[0];
            const found = [];
            rows.forEach((row, index) => {
              const [first] = row;
              const end = row.at(-1);
              if ((index > 0 || !/\p{L}/u.test(lead)) && inked(0, first.left - 1, first.top, first.bottom))
                found.push(`a dot before ${first.text}`);
              if (index < rows.length - 1 && inked(end.right + 2, frame.width, end.top, end.bottom))
                found.push(`a dot after ${end.text}`);
            });
            return found;
          }, shot.toString("base64"));
          expect(stray, `${path} at ${width}px`).toEqual([]);
        }
      }
    });
  }

  for (const width of [390, 1440]) {
    test(`at ${width}px an issue page's first heading under the hero adds no gap on top of the section's own padding`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/issues/broken-links");
      const gap = await page.locator("main .issue-body").evaluate((section) => {
        const heading = section.querySelector(":scope > h2");
        const padding = parseFloat(getComputedStyle(section).paddingTop);
        return heading.getBoundingClientRect().top - section.getBoundingClientRect().top - padding;
      });
      expect(gap).toBeLessThanOrEqual(1);
    });
  }

  test("inside a severity group the sample report's rows leave the severity to the heading on screen and to screen readers", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/demo");
    const group = page.locator("main .demo-group[data-severity='warning']");
    await expect(group.locator("h3")).toContainText("Warning");
    const badge = group.locator(".demo-issue > summary .demo-sev").first();
    await expect(badge).toHaveText(/warning/i);
    const box = await badge.boundingBox();
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    await expect(group.locator(".demo-issue-title").first()).toBeVisible();
  });
});
