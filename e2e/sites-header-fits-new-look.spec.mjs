import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const WIDTHS = [360, 390, 412, 820, 860, 900, 1000, 1100];

test("in the new look the Sites list header labels never overlap or overflow their cells from 360 to 1100 px", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the test sets each width itself");
  const email = uniqueEmail(testInfo, "sites-head");
  await signIn(page, request, email, { look: "new" });
  for (const [host, score] of [
    ["fernway-supply.example", 71],
    ["orbitbikes.example", 53]
  ]) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score, reportUrl: `https://${host}/` } });
  }
  await page.goto("/beta/sites");
  const table = page.locator(".nl-sites-table");
  await expect(table).toContainText("orbitbikes.example");

  const measure = () =>
    table.evaluate((node) => {
      const wrap = node.closest(".nl-table-wrap") || node.parentElement;
      const heads = [...node.querySelectorAll("thead th")].filter((cell) => cell.getBoundingClientRect().width > 0);
      const spans = heads.map((cell) => {
        const parts = [];
        const walker = document.createTreeWalker(cell, window.NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (!walker.currentNode.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(walker.currentNode);
          parts.push(range.getBoundingClientRect());
        }
        for (const mark of cell.querySelectorAll(".rl-sort-mark")) parts.push(mark.getBoundingClientRect());
        const cellBox = cell.getBoundingClientRect();
        return {
          label: cell.textContent.replace(/[↑↓]/g, "").trim(),
          cellLeft: cellBox.left,
          cellRight: cellBox.right,
          left: Math.min(...parts.map((part) => part.left)),
          right: Math.max(...parts.map((part) => part.right))
        };
      });
      const problems = [];
      spans.forEach((span, index) => {
        if (span.left < span.cellLeft - 0.5 || span.right > span.cellRight + 0.5)
          problems.push(`"${span.label}" overflows its cell`);
        const next = spans[index + 1];
        if (next && span.right + 4 > next.left) problems.push(`"${span.label}" touches "${next.label}"`);
      });
      if (wrap.scrollWidth > wrap.clientWidth)
        problems.push(`the table scrolls ${wrap.scrollWidth - wrap.clientWidth}px`);
      return problems;
    });

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(measure, { message: `the Sites header fits at ${width}px` }).toEqual([]);
  }
});
