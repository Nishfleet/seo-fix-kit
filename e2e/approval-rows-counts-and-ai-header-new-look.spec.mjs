import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function paidBoard(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
}

for (const width of [600, 900, 1024]) {
  test(`at ${width}px no approval row's chips run into its Approve and Ignore buttons`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "desktop widths");
    await page.setViewportSize({ width, height: 900 });
    await paidBoard(page, request, testInfo, `approve-rows-${width}`);
    const rows = page.locator("#report-panel-repair .repair-proposal-row");
    await expect(rows.first()).toBeVisible();
    const collisions = await rows.evaluateAll((list) =>
      list.flatMap((row) => {
        const buttons = row.querySelector(".proposal-actions")?.getBoundingClientRect();
        if (!buttons?.width) return [];
        return [...row.querySelectorAll("summary .status-pill")]
          .map((pill) => pill.getBoundingClientRect())
          .filter(
            (pill) =>
              pill.right > buttons.left &&
              pill.left < buttons.right &&
              pill.bottom > buttons.top &&
              pill.top < buttons.bottom
          )
          .map((pill) => `${Math.round(pill.right)} over ${Math.round(buttons.left)}`);
      })
    );
    expect(collisions).toEqual([]);
  });
}

test("at 320px the Repair board's count labels stay apart", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await paidBoard(page, request, testInfo, "counts-320");
  const labels = page.locator("#report-panel-repair .team-board-summary > div:not(.team-board-zero) > span");
  await expect(labels).toHaveCount(5);
  const spill = await labels.evaluateAll((list) =>
    list.map((label) => Math.max(0, label.scrollWidth - label.parentElement.clientWidth))
  );
  expect(spill).toEqual([0, 0, 0, 0, 0]);
});

test("AI visibility's header line gives the check date its own line", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-lede-lines");
  const status = page.locator(".aiv-head p .aiv-lede-status");
  await expect(status).toHaveCSS("display", "block");
});

test("at 320px no count label on the Repair board breaks inside a word", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await paidBoard(page, request, testInfo, "counts-words-320");
  await page.getByRole("button", { name: "Approve", exact: true }).first().click();
  const counts = page.locator("#report-panel-repair .team-board-summary:not([data-empty])");
  await expect(counts).toBeVisible();
  const broken = await counts.locator("> div:not(.team-board-zero) > span").evaluateAll((labels) =>
    labels.flatMap((label) => {
      const text = /** @type {Text} */ (label.firstChild);
      return [...text.data.matchAll(/\S+/g)]
        .filter((match) => {
          const range = document.createRange();
          range.setStart(text, match.index);
          range.setEnd(text, match.index + match[0].length);
          return range.getClientRects().length > 1 || label.scrollWidth > label.parentElement.clientWidth;
        })
        .map(([word]) => word);
    })
  );
  expect(broken).toEqual([]);
});
