import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the example audit on an empty Home has the same space above it as below", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "example-space"), { look: "new" });
  await page.goto("/beta?look=new");
  const example = page.locator(".nl-home-example");
  const setup = page.locator(".home-setup");
  await expect(example).toBeVisible();
  await expect(setup).toBeVisible();
  await expect
    .poll(() =>
      example.evaluate((node) => {
        const gap = (upper, lower) =>
          Math.round(lower.getBoundingClientRect().top - upper.getBoundingClientRect().bottom);
        const above = node.previousElementSibling;
        const below = node.nextElementSibling;
        return above && below ? gap(above, node) - gap(node, below) : null;
      })
    )
    .toBe(0);
});
