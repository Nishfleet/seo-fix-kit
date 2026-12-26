import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

test.skip(({ isMobile }) => isMobile, "the overview's two columns are the wider screens' layout");

test("a locked report's Fix Pack card starts at its heading, like the cards beside it, and offers a real Buy button", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "locked-overview");
  const offer = page.getByRole("region", { name: "Fix Pack" });
  const gap = await offer.evaluate((section) => {
    const card = /** @type {HTMLElement} */ (section.closest(".nl-card"));
    const top = card.getBoundingClientRect().top + parseFloat(getComputedStyle(card).paddingTop);
    return section.querySelector(".paid-panel-lead").getBoundingClientRect().top - top;
  });
  expect(gap, "the card's heading starts at its top").toBeLessThanOrEqual(4);

  const buy = offer.getByRole("button", { name: "Buy Fix Pack" });
  await expect(buy).toBeVisible();
  const shape = await buy.evaluate((node) => {
    const style = getComputedStyle(node);
    return { border: parseFloat(style.borderTopWidth), height: node.getBoundingClientRect().height };
  });
  expect(shape.border, "Buy has a button's outline").toBeGreaterThanOrEqual(1);
  expect(shape.height, "Buy is one control high").toBeGreaterThanOrEqual(32);
});
