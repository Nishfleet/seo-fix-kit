import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("the Clients sort headers and their arrows fit the table on phones", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  const email = uniqueEmail(testInfo, "clients-headers");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (const [host, score, daysAgo] of [
    ["falling.example", 90, 9],
    ["falling.example", 70, 2],
    ["steady.example", 80, 1]
  ])
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` }
    });
  await page.goto("/beta/agency");
  const change = page.getByRole("columnheader", { name: /Change/ });
  await expect(change).toBeVisible();
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const over = await page.locator(".agency-nl-scroll").evaluate((box) => box.scrollWidth - box.clientWidth);
    expect(over, `pixels cut from the table's end at ${width}px`).toBe(0);
    await expect(change.locator(".agency-nl-sort-mark")).toBeInViewport({ ratio: 1 });
  }
});
