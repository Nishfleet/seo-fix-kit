import { expect, test } from "./fixtures.mjs";

const linesOfText = (nodes) =>
  nodes.map((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return `${node.textContent}: ${new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size}`;
  });

test("word counter values stay on one line in the narrow result column", async ({ page }) => {
  await page.goto("/?look=new");
  for (const width of [320, 961, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/tools/word-counter");
    await page.getByRole("button", { name: "Example" }).click();
    const values = page.locator("main .tool-stats dd");
    await expect(values.first()).not.toHaveText("0");
    const lines = await values.evaluateAll(linesOfText);
    expect(
      lines.filter((line) => !line.endsWith(": 1")),
      `at ${width}px`
    ).toEqual([]);
    if (width === 1024) {
      const grid = await page.locator("main .tool-stats").boundingBox();
      const last = await page.locator("main .tool-stats > div").last().boundingBox();
      expect(last.width, "the odd card out fills its row").toBeCloseTo(grid.width, 0);
    }
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });

  test("an API request sample keeps each line whole and scrolls sideways, with Copy in a bar above the code", async ({
    page
  }) => {
    await page.goto("/?look=new");
    await page.goto("/docs/api");
    const examples = page.locator("#createAudit details.api-examples");
    if ((await examples.getAttribute("open")) === null) await examples.locator(":scope > summary").click();
    const wrap = examples.locator(".code-wrap").first();
    const code = wrap.locator("pre.api-code");
    await expect(code).toBeVisible();
    const shown = await code.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return {
        rows: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
        lines: node.textContent.trimEnd().split("\n").length,
        scrolls: node.scrollWidth > node.clientWidth + 1
      };
    });
    expect(shown.rows, "no line breaks part way").toBe(shown.lines);
    expect(shown.scrolls).toBe(true);
    const copy = await wrap.getByRole("button", { name: /copy/i }).boundingBox();
    const box = await code.boundingBox();
    expect(copy.y + copy.height, "Copy does not overlap the code").toBeLessThanOrEqual(box.y);
    expect(box.y - copy.y - copy.height, "no empty strip under Copy").toBeLessThanOrEqual(10);
  });
});

test("the endpoint filter's focus ring is not clipped by the sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?look=new");
  await page.goto("/docs/api");
  const input = page.getByRole("searchbox", { name: "Find an endpoint" });
  await input.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  const overhang = await input.evaluate((node) => {
    const style = getComputedStyle(node);
    const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const field = node.getBoundingClientRect();
    const side = node.closest(".side-api").getBoundingClientRect();
    return Math.max(side.left - (field.left - ring), field.right + ring - side.right);
  });
  expect(overhang).toBeLessThanOrEqual(0.5);
});

test("the help search's no-match panel is as wide as the search field", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?look=new");
  await page.goto("/docs");
  const input = page.locator("#help-q");
  await input.fill("zzzzqq");
  const panel = page.locator(".help-search .filter-empty");
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox()).width).toBeCloseTo((await input.boundingBox()).width, 0);
});
