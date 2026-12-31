import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.mjs";

const MARKETING = [
  "/",
  "/pricing",
  "/features",
  "/tools",
  "/tools/meta-tags",
  "/tools/redirect-checker",
  "/integrations",
  "/blog",
  "/demo",
  "/about",
  "/agencies",
  "/ai-answer-readiness",
  "/best-seo-tools-for-agencies",
  "/wordpress-seo-audit",
  "/webflow-seo-audit",
  "/rendered-vs-static-seo-audit",
  "/vs/screaming-frog",
  "/nope-404-page"
];
const READING = ["/docs", "/docs/api", "/glossary", "/issues/broken-links", "/security", "/terms", "/support"];

const SCALE = {
  320: { marketing: 30, reading: 28, lines: 4 },
  1180: { marketing: 56, reading: 40, lines: 3 },
  1440: { marketing: 56, reading: 40, lines: 3 }
};

const headline = (page) =>
  page.locator("main h1").evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      size: Math.round(parseFloat(style.fontSize)),
      lines: Math.round(node.getBoundingClientRect().height / parseFloat(style.lineHeight))
    };
  });

test.beforeEach(async ({ context, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
});

for (const [width, scale] of Object.entries(SCALE)) {
  for (const [tier, paths] of [
    ["marketing", MARKETING],
    ["reading", READING]
  ]) {
    test(`at ${width}px ${tier} headlines share one size and keep to ${scale.lines} lines`, async ({ page }) => {
      await page.setViewportSize({ width: Number(width), height: 900 });
      for (const path of paths) {
        await page.goto(path);
        await expect.poll(async () => (await headline(page)).size, path).toBe(scale[tier]);
        await expect.poll(async () => (await headline(page)).lines, path).toBeLessThanOrEqual(scale.lines);
      }
    });
  }
}

for (const width of [1180, 1200, 1240, 1440]) {
  test(`at ${width}px the home fix's code keeps each line whole`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect
      .poll(() =>
        page.locator(".nh .crawl-demo-fix pre").evaluate((pre) => {
          const lineHeight = parseFloat(getComputedStyle(pre).lineHeight);
          return [...pre.querySelectorAll("ins")].map((line) =>
            Math.round(line.getBoundingClientRect().height / lineHeight)
          );
        })
      )
      .toEqual([1, 1]);
  });
}

test("at 1440px one wire on the integrations picture ends at a bracket around all its sources", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/integrations");
  await expect
    .poll(() =>
      page.locator(".art-connect .art-tiles").evaluate((tiles) => {
        const wire = tiles.parentElement.querySelector(".art-wire").getBoundingClientRect();
        const box = tiles.getBoundingClientRect();
        return {
          bracketed: parseFloat(getComputedStyle(tiles).borderLeftWidth) > 0,
          joined: Math.abs(wire.right - box.left) <= 1
        };
      })
    )
    .toEqual({ bracketed: true, joined: true });
});

for (const width of [320, 390]) {
  test(`at ${width}px the agency tools jump row fades at the edge more links lie past`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/best-seo-tools-for-agencies");
    await expect
      .poll(() =>
        page.locator("main .tool-index ol").evaluate((row) => ({
          scrolls: row.scrollWidth > row.clientWidth,
          fades: getComputedStyle(row).maskImage.startsWith("linear-gradient")
        }))
      )
      .toEqual({ scrolls: true, fades: true });
  });
}

for (const path of ["/templates/technical-seo-checklist", "/integrations/microsoft-clarity"]) {
  test(`breadcrumb links on ${path} are told apart by more than colour`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("main .growth-crumbs a").first()).toHaveCSS("text-decoration-line", "underline");
    const { violations } = await new AxeBuilder({ page }).withRules(["link-in-text-block"]).analyze();
    expect(violations).toEqual([]);
  });
}

test("the API reference's common errors line up status and meaning in ruled rows at body size", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs/api");
  await expect
    .poll(() =>
      page.locator("main .api-errors").evaluate((list) => {
        const rows = [...list.children];
        const meaningStart = (row) => row.getBoundingClientRect().left + parseFloat(getComputedStyle(row).paddingLeft);
        return {
          size: [...new Set(rows.map((row) => getComputedStyle(row).fontSize))],
          ruled: rows.every((row) => parseFloat(getComputedStyle(row).borderTopWidth) > 0),
          columns: rows.every((row) => row.querySelector("code").getBoundingClientRect().right < meaningStart(row))
        };
      })
    )
    .toEqual({ size: ["16px"], ruled: true, columns: true });
});
