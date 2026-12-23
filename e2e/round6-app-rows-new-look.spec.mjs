import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Sign out in the phone More sheet stays plain under a pointer, as on a narrow desktop window", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "A phone has no hover; this checks a pointer at phone width.");
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, request, uniqueEmail(testInfo, "more-hover"), { look: "new" });
  await page.goto("/beta");
  await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  const signOut = page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Sign out" });
  await signOut.hover();
  expect(await signOut.evaluate((node) => getComputedStyle(node).textDecorationLine)).toBe("none");
});

test("in the new look Billing names the report tab Fix packs are bought from as it is labelled", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "billing-tab-name");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/settings/billing");
  const main = page.locator("#app-main");
  await expect(main).toContainText("bought from its To fix tab");
  await expect(main).not.toContainText("Problems tab");
});

test("in the new look AI visibility loads with cards and question rows in place, not three bars", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "ai-cold"), { look: "new" });
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/ai-visibility", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/ai-visibility");
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading).toBeVisible();
  await expect(loading.locator(".aiv-nl-loading-card")).toHaveCount(2);
  await expect(loading.locator(".aiv-nl-loading-row")).toHaveCount(5);
  release();
  await expect(loading).toHaveCount(0);
});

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
