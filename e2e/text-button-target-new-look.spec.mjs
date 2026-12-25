import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look text buttons keep a 24 px target without moving the text around them", async ({
  page,
  request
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
    buttons.filter(({ height }) => height < 24),
    "text buttons whose target is under 24 px"
  ).toEqual([]);
  expect(
    buttons.filter(({ footprint }) => footprint > 1),
    "text buttons that take more room in the layout than their text"
  ).toEqual([]);
});
