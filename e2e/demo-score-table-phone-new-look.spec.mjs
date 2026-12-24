import { expect, test } from "./fixtures.mjs";

for (const width of [320, 390]) {
  test(`the sample report's points table at ${width}px shows each problem as a card with whole words and no overlaps`, async ({
    browser,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    const context = await browser.newContext({ baseURL, viewport: { width, height: 844 } });
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await context.newPage();
    await page.goto("/demo");
    const fold = page.locator(".demo-score-fold");
    await fold.getByText("How the score adds up").click();
    const table = fold.locator("table.demo-breakdown");
    await expect(table).toBeVisible();
    const rows = table.locator("tbody tr");
    expect(await rows.count()).toBeGreaterThanOrEqual(5);
    const report = await table.evaluate((element) => {
      const scroll = element.closest(".demo-scroll");
      const box = (node) => node.getBoundingClientRect();
      const overlaps = (a, b) =>
        a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      const lineCount = (node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      };
      const brokenWords = [];
      const collisions = [];
      const outside = [];
      for (const row of element.querySelectorAll("tbody tr")) {
        const problem = row.querySelector("th a");
        const badge = row.querySelector(".demo-sev");
        const cells = [...row.cells];
        for (const word of problem.textContent.split(/\s+/)) {
          if (word.length > 12) continue;
          const text = problem.firstChild;
          const start = problem.textContent.indexOf(word);
          const range = document.createRange();
          range.setStart(text, start);
          range.setEnd(text, start + word.length);
          if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) brokenWords.push(word);
        }
        const parts = [badge, ...cells.slice(2)];
        for (let one = 0; one < parts.length; one += 1)
          for (let two = one + 1; two < parts.length; two += 1)
            if (overlaps(box(parts[one]), box(parts[two]))) collisions.push(row.textContent.trim());
        if (box(badge).right > box(badge.parentElement).right + 0.5) collisions.push(`badge ${row.textContent.trim()}`);
        if (lineCount(badge) > 1) collisions.push(`badge wraps ${row.textContent.trim()}`);
        for (const cell of cells) if (box(cell).right > box(scroll).right + 1) outside.push(cell.textContent.trim());
      }
      return {
        brokenWords,
        collisions,
        outside,
        scrolls: scroll.scrollWidth - scroll.clientWidth,
        page: document.documentElement.scrollWidth - window.innerWidth
      };
    });
    expect(report.brokenWords).toEqual([]);
    expect(report.collisions).toEqual([]);
    expect(report.outside).toEqual([]);
    expect(report.scrolls).toBeLessThanOrEqual(0);
    expect(report.page).toBeLessThanOrEqual(0);
    const first = rows.first();
    await expect(first.locator("td").nth(1)).toHaveText(/^\d+$/);
    await expect(first.locator("td").nth(1)).toBeVisible();
    await expect(table.locator("tfoot tr").last()).toContainText("Score: 100");
    await context.close();
  });
}
