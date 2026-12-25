import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look text buttons keep a 24 px target, 26 px on touch, without moving the text around them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "text-button-target");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/settings/security?look=new");
  await expect(page.getByRole("heading", { name: "Account activity" })).toBeVisible();
  const buttons = await page.evaluate(() =>
    [...document.querySelectorAll(".settings-panel .text-button")]
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const text = node.ownerDocument.createRange();
        text.selectNodeContents(node);
        const glyphs = text.getBoundingClientRect();
        const margin = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
        return {
          label: node.textContent.trim(),
          height: Math.round(box.height),
          footprint: Math.round(box.height + margin - glyphs.height)
        };
      })
  );
  expect(buttons.map(({ label }) => label)).toEqual(expect.arrayContaining(["Sign out here", "Set up"]));
  expect(
    buttons.filter(({ height }) => height < (isMobile ? 26 : 24)),
    "text buttons whose target is under 24 px, or 26 px on touch"
  ).toEqual([]);
  expect(
    buttons.filter(({ footprint }) => footprint > 1),
    "text buttons that take more room in the layout than their text"
  ).toEqual([]);
});

test("in the new look the phone More sheet rows sit one under another without overlapping", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the More sheet is the phone's tab bar menu");
  await signIn(page, request, uniqueEmail(testInfo, "more-rows-apart"), { look: "new" });
  await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  const rows = page.getByRole("navigation", { name: "More pages" }).locator(":scope > :is(a, button)");
  await expect(rows.filter({ hasText: "Sign out" })).toBeVisible();
  const boxes = await rows.evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { label: node.textContent.trim(), top: Math.round(box.top), bottom: Math.round(box.bottom) };
    })
  );
  expect(boxes.map(({ label }) => label)).toEqual(expect.arrayContaining(["Help", "Sign out"]));
  const overlaps = boxes
    .slice(1)
    .flatMap((row, index) => (row.top < boxes[index].bottom ? [`${row.label} overlaps ${boxes[index].label}`] : []));
  expect(overlaps, "More sheet rows that overlap the row above").toEqual([]);
});

/** @description Every visible control on the page whose target is under 24 px in either direction (WCAG 2.5.8). A link
 * inside a sentence is left out, as the criterion allows: its line of text sets its size.
 * @param {import("@playwright/test").Page} page */
const smallTargets = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".app-shell :is(a[href], button, summary, select, [role='button'], [role='tab'])")]
      .filter((node) => node.getClientRects().length > 0 && !node.closest("[inert], [aria-hidden='true']"))
      .filter((node) => {
        const block = node.closest("p, li, dd, td");
        const own = node.textContent.trim();
        return !(block && block.textContent.trim().length > own.length + 1 && node.matches("a, .inline-link"));
      })
      .map((node) => {
        const box = node.getBoundingClientRect();
        return {
          control: node.getAttribute("aria-label") || node.textContent.trim().slice(0, 40) || node.className,
          width: Math.round(box.width),
          height: Math.round(box.height)
        };
      })
      .filter(({ width, height }) => width < 24 || height < 24)
  );

const TARGET_PAGES = [
  { path: "/beta", ready: "targets.example" },
  { path: "/beta/sites", ready: "targets.example" },
  { path: "/beta/sites/targets.example", ready: "targets.example" },
  { path: "/beta/sites/targets.example#connections", ready: "Traffic and speed" },
  { path: "/beta/reports", ready: "targets.example" },
  { path: "/beta/developers", ready: "API keys" },
  { path: "/beta/settings/security", ready: "Account activity" },
  { path: "/beta/settings/notifications", ready: "Email updates" },
  { path: "/beta/settings/appearance", ready: "Appearance" },
  { path: "/beta/settings/billing", ready: "Plan" }
];

for (const { path, ready } of TARGET_PAGES) {
  test(`in the new look every control on ${path} keeps at least a 24 px target`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, "small-targets");
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: "targets.example" } });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://targets.example/" } });
    await page.goto(path);
    await expect(page.getByText(ready).filter({ visible: true }).first()).toBeVisible();
    expect(await smallTargets(page), "controls whose target is under 24 px").toEqual([]);
  });
}
