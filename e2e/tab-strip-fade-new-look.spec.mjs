import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look every phone tab row that overflows fades its cut end the same way, and one that fits does not", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "tab rows only scroll on a phone");
  const email = uniqueEmail(testInfo, "tab-fade");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 55, reportUrl: "https://orbitbikes.example/" }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const fadeOf = async (strip) => {
    await expect(strip).toBeVisible();
    const overflows = await strip.evaluate((node) => node.scrollWidth > node.clientWidth + 1);
    if (overflows) await expect(strip).toHaveAttribute("data-more", /end/);
    else await expect(strip).not.toHaveAttribute("data-more", /./);
    return { overflows, mask: await strip.evaluate((node) => getComputedStyle(node).maskImage) };
  };

  await page.goto("/beta/sites/orbitbikes.example");
  const site = await fadeOf(page.getByRole("tablist", { name: "Site sections" }));
  await page.goto("/beta/developers/webhooks");
  const developers = await fadeOf(page.getByRole("tablist", { name: "Developers" }));
  await page.goto("/beta/agency");
  const clients = await fadeOf(page.getByRole("tablist", { name: "Agency tools" }));

  expect(site.overflows && developers.overflows).toBe(true);
  expect(site.mask, "the site tabs fade").toContain("linear-gradient");
  expect(site.mask, "one fade for every tab row").toBe(developers.mask);
  expect(clients.mask, "the clients tabs use the same fade when they are cut, and none when they fit").toBe(
    clients.overflows ? developers.mask : "none"
  );
});
