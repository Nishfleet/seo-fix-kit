import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the phone webhook site checkboxes line up one per row", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "The column is a phone layout.");
  const email = uniqueEmail(testInfo, "webhook-sites-phone");
  await signIn(page, request, email, { look: "new" });
  for (const host of ["fernway-supply.example", "harborandpine.example", "lumen.example", "noaudit.example"])
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta/developers/webhooks");
  const boxes = page.locator(".webhook-sites label");
  await expect(boxes).toHaveCount(4);
  const lefts = await boxes.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().left)));
  expect(new Set(lefts).size, `left edges ${lefts.join(", ")}`).toBe(1);
});
