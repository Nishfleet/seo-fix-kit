import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";
test.use({ allowFailedRequests: true });
test("explore", async ({ page, request }, testInfo) => {
  test.setTimeout(120000);
  const email = uniqueEmail(testInfo, "net");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  for (const p of ["/beta", "/beta/reports", `/beta/reports/${id}`, "/beta/sites", "/beta/agency", "/beta/agency?tab=proposals", "/beta/developers", "/beta/developers/api-keys", "/beta/developers/webhooks", "/beta/settings", "/beta/settings/security", "/beta/settings/billing"]) {
    await page.goto(p + (p.includes("?") ? "&" : "?") + "look=new");
    await page.waitForTimeout(1500);
    const btns = await page.locator("main button:visible, main a[role=tab]:visible, main [role=tab]:visible").evaluateAll(els => els.map(e => (e.getAttribute("aria-label") || e.textContent).trim().slice(0,40)));
    console.log("PAGE", p, page.url(), "\n  ", JSON.stringify(btns));
    await page.screenshot({ path: `/tmp/claude-0/-home-user/5ecfc1b8-b80a-511c-9655-c9819367dfcb/scratchpad/${p.replace(/\W/g,"_")}.png`, fullPage: false });
  }
});
