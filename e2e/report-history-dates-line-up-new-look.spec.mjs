import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("History lines every date up under the Date heading, with the open caret inside the date column", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "history-dates-line-up");
  const host = `history-${Date.now()}.example`;
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  let id = "";
  for (const [at, score] of [61, 60, 53].entries()) {
    const busy = at > 0 ? { busy: true, busyDrop: { "Breadcrumb schema is invalid": 9999 } } : {};
    id = await seed(request, {
      ownerEmail: email,
      score,
      daysAgo: (2 - at) * 7 + 1,
      reportUrl: `https://${host}/`,
      ...busy
    });
  }
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("tab", { name: /^History/ }).click();
  const table = page.locator("table.rnl-checks");
  await expect(table.locator(".rnl-check-toggle").first()).toBeVisible();
  const layout = await table.evaluate((root) => {
    const textLeft = (/** @type {Element} */ node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return Math.round(range.getBoundingClientRect().left);
    };
    const heading = /** @type {HTMLElement} */ (root.querySelector("thead th"));
    const caret = /** @type {HTMLElement} */ (root.querySelector(".rnl-check-caret"));
    return {
      columnLeft: Math.round(heading.getBoundingClientRect().left),
      headingText: textLeft(heading),
      caretLeft: Math.round(caret.getBoundingClientRect().left),
      opening: [...root.querySelectorAll(".rnl-check-toggle .rnl-check-when")].map(textLeft),
      plain: [...root.querySelectorAll(".rnl-check-date .rnl-check-when")].map(textLeft)
    };
  });
  expect(layout.opening.length && layout.plain.length, "both kinds of row are on screen").toBeTruthy();
  expect(new Set([...layout.opening, ...layout.plain]), "every date starts on one line").toEqual(
    new Set([layout.headingText])
  );
  expect(layout.caretLeft, "the caret sits inside the date column").toBeGreaterThanOrEqual(layout.columnLeft);
  expect(layout.caretLeft, "and before the dates").toBeLessThan(layout.headingText);
});
