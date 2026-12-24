import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a long report Pages list keeps its column labels under the top bar as it scrolls", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones show the pages as cards, with no header row");
  const email = uniqueEmail(testInfo, "sticky-head");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 53, busy: true, reportUrl: "https://sticky-head.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const head = page.locator(".page-table-head");
  await expect(head).toBeVisible();
  const rows = page.locator(".page-table-row:not(.page-table-head)");
  await expect(rows).toHaveCount(25);
  await rows.nth(20).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  const bar = await page.locator(".nl-topbar").boundingBox();
  const box = await head.boundingBox();
  expect(Math.abs(box.y - (bar.y + bar.height)), "the header row sits right under the top bar").toBeLessThanOrEqual(1);
  const onTop = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".page-table-head")),
    { x: box.x + 8, y: box.y + box.height / 2 }
  );
  expect(onTop, "the labels draw over the rows, not under them").toBe(true);
  expect(await head.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
});
