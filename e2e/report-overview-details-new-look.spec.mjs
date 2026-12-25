import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu, seed, signIn } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {import("@playwright/test").Locator} locator */
const box = async (locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error("not drawn");
  return found;
};

test("in the new look a locked report's score card lines up with the cards beside it and keeps each section's squares on one line", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the cards sit side by side only on a wide screen");
  await page.setViewportSize({ width: 1440, height: 900 });
  await busyReport(page, request, testInfo, "locked-overview");
  const scoreTitle = page.locator(".rnl-hero-head .nl-card-title");
  const areasTitle = page.locator(".nl-side .nl-card-title", { hasText: "Where the problems are" });
  expect(Math.round((await box(scoreTitle)).y), "the two card titles share one line").toBe(
    Math.round((await box(areasTitle)).y)
  );
  const products = page.locator(".rnl-hero .rnl-band-row", { hasText: "/products" }).locator(".nl-band");
  const rows = await products.evaluate(
    (band) => new Set([...band.children].map((square) => Math.round(square.getBoundingClientRect().top))).size
  );
  expect(rows, "the biggest section's squares keep to one line").toBe(1);
  const offer = page.locator(".nl-side .nl-card", { has: page.locator("#fix-pack") });
  const buy = page.locator("#fix-pack-buy");
  const [card, button] = await Promise.all([box(offer), box(buy)]);
  const padding = await offer.evaluate((element) => parseFloat(getComputedStyle(element).paddingBottom));
  expect(
    Math.abs(card.y + card.height - padding - (button.y + button.height)),
    "Buy Fix Pack sits at the foot of its card, with no empty space under it"
  ).toBeLessThanOrEqual(2);
});

test("in the new look the Repair board's suggested questions are chips, and Ask is ready before a question is typed", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "board-ask-chips");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Questions about your audit, answered from its findings" });
  const suggestions = panel.getByRole("group", { name: "Suggested questions" });
  await expect(suggestions).toBeVisible();
  expect(
    await suggestions.evaluate((group) => getComputedStyle(group).backgroundColor),
    "the chips sit on the card, not in a grey track"
  ).toBe("rgba(0, 0, 0, 0)");
  const chips = await suggestions.getByRole("button").evaluateAll((buttons) =>
    buttons.map((button) => ({
      border: getComputedStyle(button).borderTopStyle,
      dot: getComputedStyle(button, "::before").content
    }))
  );
  expect(chips.length).toBe(3);
  for (const chip of chips)
    expect(chip, "each suggestion is a hairline chip with no dot").toEqual({ border: "solid", dot: "none" });
  const gap = await panel.evaluate((root) => {
    const chips = root.querySelector("[aria-label='Suggested questions']")?.getBoundingClientRect();
    const label = root.querySelector("label[for='assistant-question']")?.getBoundingClientRect();
    return chips && label ? Math.round(label.top - chips.bottom) : null;
  });
  expect(gap, "the question field keeps clear of the chips").toBeGreaterThanOrEqual(12);
  const ask = panel.getByRole("button", { name: "Ask", exact: true });
  await expect(ask).toBeEnabled();
  await ask.click();
  await expect(panel.getByLabel("Your question"), "Ask with no question puts you in the question field").toBeFocused();
});

test("in the new look a sideways-scrolling code block in the problem drawer takes focus with the app's ring", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "drawer-code-ring");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  const code = drawer.locator(".code-block").first();
  await expect(code).toBeVisible();
  const pre = code.locator("pre");
  expect(
    await pre.evaluate((element) => element.scrollWidth > element.clientWidth),
    "the code is wider than the drawer"
  ).toBe(true);
  await code.getByRole("button", { name: "Copy code" }).focus();
  await page.keyboard.press("Tab");
  await expect(pre).toBeFocused();
  const rings = await code.evaluate((block) => {
    const inner = getComputedStyle(/** @type {HTMLElement} */ (block.querySelector("pre")));
    const outer = getComputedStyle(block);
    return { pre: inner.outlineStyle, block: `${outer.outlineStyle} ${outer.outlineWidth}` };
  });
  expect(rings, "the ring is the app's 2px ring around the block, not the browser's own on the code").toEqual({
    pre: "none",
    block: "solid 2px"
  });
});
