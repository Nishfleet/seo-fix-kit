import { expect, test } from "./fixtures.mjs";
import { busyReport, seed, signIn } from "./support/report-session.mjs";

const HOST = "northernorchard.gardencentresupplies.example";

test("on the narrowest phones a drawer title takes the full width, under the stepper", async ({
  page,
  request
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await busyReport(page, request, testInfo, "drawer-title-room");
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer.getByRole("button", { name: "Next problem" })).toBeVisible();
  const head = await drawer.locator(".side-panel-head").evaluate((node) => {
    const box = (selector) => node.querySelector(selector).getBoundingClientRect();
    const title = box("h2");
    const nav = box(".side-panel-nav");
    const close = box("button[aria-label='Close']");
    return {
      share: title.width / node.getBoundingClientRect().width,
      navAbove: nav.bottom <= title.top + 1,
      closeAbove: close.bottom <= title.top + 1,
      closeBesideNav: Math.abs(close.top + close.height / 2 - (nav.top + nav.height / 2))
    };
  });
  expect(head.share).toBeGreaterThan(0.85);
  expect(head).toMatchObject({ navAbove: true, closeAbove: true });
  expect(head.closeBesideNav).toBeLessThan(4);
});

test("a long hostname in a drawer title breaks at its dots, not inside a word", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const email = await signIn(page, request, testInfo, "drawer-title-host");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await seed(request, { ownerEmail: email, score: 60, reportUrl: `https://${HOST}/` });
  await page.goto(`/beta/agency?look=new&client=${HOST}`);
  const title = page.locator("dialog.agency-nl-panel h2");
  await expect(title).toHaveText(HOST);
  const broken = await title.evaluate((node) => {
    const walker = document.createTreeWalker(node, window.NodeFilter.SHOW_TEXT);
    const words = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      for (const match of text.textContent.matchAll(/[^\s.-]+/g)) {
        const range = document.createRange();
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        if (range.getClientRects().length > 1) words.push(match[0]);
      }
    }
    return words;
  });
  expect(broken).toEqual([]);
});
