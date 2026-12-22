import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const dictionary = {
  "Your score goes from {0} to {1} once the top {2} are in.":
    '<img src=x onerror="window.__injected=1"> Con {2} arreglados, tu nota pasa de {0} a {1}.',
  "{0} once, for this report.": "{0} una vez {1}.",
  Home: "Inicio"
};

test("a translated sentence keeps its bold value, never runs translated HTML, and falls back to English when broken", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "whole");
  await page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  const stakes = page.locator(".rnl-teaser-stakes");
  const score = stakes.locator("li").filter({ hasText: "Your score goes from" });
  await expect(score).toBeVisible();
  const target = (await score.locator("strong").textContent()).trim();

  await page.route("**/i18n/es.json", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/ui-translations/es", (route) => route.fulfill({ json: { language: "es", dictionary } }));
  await page.goto(`/beta/reports/${id}?lang=es`);
  const translated = stakes.locator("li").filter({ hasText: "tu nota pasa de" });
  await expect(translated).toHaveText(
    new RegExp(`^<img src=x onerror="window.__injected=1"> Con .+ arreglados, tu nota pasa de \\d+ a ${target}\\.$`)
  );
  await expect(translated.locator("strong")).toHaveText(target);
  await expect(stakes.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => window.__injected)).toBeUndefined();
  await expect(page.locator(".rnl-teaser-price")).toContainText("once, for this report.");
});
