import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the desktop webhook site checkboxes sit in aligned columns", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones list one site per line");
  const email = uniqueEmail(testInfo, "webhook-sites-desktop");
  await signIn(page, request, email, { look: "new" });
  const hosts = [
    "fernway-supply.example",
    "harborandpine.example",
    "lumenclinic.example",
    "noaudit.example",
    "orbitbikes.example"
  ];
  for (const host of hosts) await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta/developers/webhooks");
  const labels = page.locator(".developer-webhook-form .webhook-sites label");
  await expect(labels).toHaveCount(hosts.length);
  const spots = await labels.evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { left: Math.round(box.left), top: Math.round(box.top) };
    })
  );
  const columns = [...new Set(spots.map((spot) => spot.left))].sort((a, b) => a - b);
  const perRow = spots.filter((spot) => spot.top === spots[0].top).length;
  expect(columns.length, `left edges ${spots.map((spot) => spot.left).join(", ")}`).toBe(perRow);
  expect(perRow).toBeGreaterThan(1);
});
