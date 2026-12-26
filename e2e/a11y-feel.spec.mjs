import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("in forced colours the focused tab and the chosen tab still show", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "a11y-forced");
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/beta/settings?look=new");
  const general = page.getByRole("tab", { name: "General" });
  await expect(general).toHaveAttribute("aria-selected", "true");
  await general.focus();
  await page.keyboard.press("ArrowRight");
  const focused = page.locator('[role="tab"]:focus-visible');
  await expect(focused).toHaveCount(1);
  const ring = await focused.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(ring).toBe("solid");
  const chosen = await page
    .locator('[role="tab"][aria-selected="true"]')
    .evaluate((element) => parseFloat(getComputedStyle(element).borderBottomWidth));
  expect(chosen).toBeGreaterThanOrEqual(2);
});

test.describe("report", () => {
  test.use({ allowFailedRequests: true });

  test("report section rows are big enough to tap, say what they show, and checkout errors are announced", async ({
    page,
    request
  }, testInfo) => {
    const email = await signIn(page, request, testInfo, "a11y-report");
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
    await page.goto(`/beta/reports/${id}?look=new`);
    const rows = page.locator(".rnl-band-row");
    await expect(rows.first()).toBeVisible();
    const heights = await rows.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().height).filter((height) => height > 0)
    );
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(24);
    const first = rows.first();
    const visible = (await first.locator(".rnl-band-name").innerText()).trim();
    await expect(first).toHaveAccessibleName(
      new RegExp(`^${visible.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} [\\d,]+ pages? ?, [\\d,]+ losing points?$`)
    );

    await page.locator(".finding-row-button").first().click();
    const panel = page.locator("dialog.side-panel");
    await expect(panel.getByRole("heading", { level: 3, name: "The fix" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.route("**/api/beta/fix-request", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Checkout is down." })
      })
    );
    const buy = page.getByRole("button", { name: "Buy Fix Pack" }).first();
    await buy.click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: /Checkout|checkout|try again/i })
        .first()
    ).toBeVisible();
  });
});
