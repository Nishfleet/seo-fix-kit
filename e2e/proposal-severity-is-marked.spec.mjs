import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("a client proposal marks each fix's severity in its colour, in light and dark", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "proposal-severity");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  const made = await page.request.post(`/api/reports/${id}/proposals`, {
    data: { title: "Repair plan", clientName: "Orbit Bikes", price: 1200, currency: "USD", billing: "once" }
  });
  expect(made.ok()).toBe(true);
  await page.goto(new URL((await made.json()).proposal.url).pathname);
  const marks = (severity) =>
    page
      .locator(`.scope .cl-sev-${severity}`)
      .first()
      .evaluate((node) => ({
        text: getComputedStyle(node).color,
        dot: getComputedStyle(node, "::before").backgroundColor,
        plain: getComputedStyle(node.parentElement).color
      }));
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    await page.emulateMedia({ colorScheme });
    const critical = await marks("critical");
    const warning = await marks("warning");
    expect(critical.dot).toBe("rgb(194, 58, 47)");
    expect(warning.dot).toBe("rgb(194, 122, 18)");
    expect(critical.text).not.toBe(critical.plain);
    expect(warning.text).not.toBe(warning.plain);
    expect(critical.text).not.toBe(warning.text);
  }
});
