import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("the report draws a site at the site's own scale, with full squares on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "squares");
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-bands .nl-map-key")).toContainText("8 pages a square");
  const widths = await page
    .locator(".rnl-band-row .nl-band i")
    .evaluateAll((squares) =>
      squares.map((square) => square.getBoundingClientRect().width).filter((width) => width > 0)
    );
  expect(widths.length).toBeGreaterThan(10);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(isMobile ? 6 : 8);
});
