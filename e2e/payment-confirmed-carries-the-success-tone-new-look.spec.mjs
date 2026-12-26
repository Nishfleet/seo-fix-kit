import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a confirmed Fix Pack payment is drawn in the success tone with a check", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "paid-tone");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.route("https://test.dodopayments.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Dodo checkout</title><h1>Checkout</h1>" })
  );
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("region", { name: "Fix Pack" }).getByRole("button", { name: "Buy Fix Pack" }).click();
  await expect(page).toHaveURL(/test\.dodopayments\.com/);
  const paid = await (await request.post("/__e2e/dodo/pay", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new&checkout=return&fixRequestId=${paid.fixRequestId}`);

  const panel = page.locator(".fix-status-panel", { has: page.getByRole("heading", { name: "Payment confirmed" }) });
  await expect(panel).toBeVisible();
  const look = await panel.evaluate((element) => {
    const shell = getComputedStyle(document.querySelector(".app-shell"));
    const probe = document.createElement("span");
    probe.style.color = shell.getPropertyValue("--accent-soft");
    probe.style.borderColor = shell.getPropertyValue("--tone-good");
    document.body.append(probe);
    const want = { wash: getComputedStyle(probe).color, ink: getComputedStyle(probe).borderTopColor };
    probe.remove();
    const mark = getComputedStyle(element.querySelector("h2"), "::before");
    return { ...want, background: getComputedStyle(element).backgroundColor, mark: mark.backgroundColor };
  });
  expect(look.background, "the panel sits in the success wash").toBe(look.wash);
  expect(look.mark, "a check in the success ink marks the heading").toBe(look.ink);
});
