import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ reducedMotion: "reduce" });

const SITE = "fernway-supply.example";

test("rows of the Sites and site Reports tables keep 10px above and below their words on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  const email = uniqueEmail(testInfo, "row-room");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: SITE } });
  for (const daysAgo of [8, 1])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, daysAgo, reportUrl: `https://${SITE}/` } });
  const views = [
    ["/beta/sites?look=new", "Sites"],
    [`/beta/sites/${SITE}?look=new#reports`, "Reports for this site"]
  ];
  for (const width of [320, 390, 860]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [address, name] of views) {
      await page.goto(address);
      const cells = page.getByRole("table", { name }).locator("tbody td");
      await expect(cells.first()).toBeVisible();
      const rooms = await cells.evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getClientRects().length)
          .map((node) => {
            const style = getComputedStyle(node);
            return [style.paddingTop, style.paddingBottom, node.parentElement.getBoundingClientRect().height >= 44];
          })
      );
      for (const room of rooms) expect(room, `${name} at ${width}px`).toEqual(["10px", "10px", true]);
    }
  }
});
