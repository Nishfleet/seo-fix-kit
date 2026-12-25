import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("an owner buys a Fix Pack from a report and sees the payment confirmed @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "buyer");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.route("https://test.dodopayments.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Dodo checkout</title><h1>Dodo test checkout</h1>"
    })
  );
  await page.goto(`/beta/reports/${id}`);
  const fixPack = page.locator(".paid-panel");
  await expect(fixPack.getByText("$99.00, one-time for this report.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Get the fix files" })).toBeVisible();
  await fixPack.getByText("What you get").click();
  await expect(fixPack.getByText("Download with the Fix Pack")).toBeVisible();
  await expect(fixPack.getByText("Every fix in one checklist: 2 fixes, most important first")).toBeVisible();
  expect((await page.request.get(`/api/reports/${id}/fix-kit.zip`)).status()).toBe(402);
  await fixPack.getByRole("button", { name: "Buy Fix Pack" }).click();
  await expect(page).toHaveURL(/^https:\/\/test\.dodopayments\.com\/session\/cs_e2e_\d+$/);
  await expect(page.getByRole("heading", { name: "Dodo test checkout" })).toBeVisible();

  const paid = await (await request.post("/__e2e/dodo/pay", { data: { ownerEmail: email } })).json();
  expect(paid).toMatchObject({ received: true, paid: true });

  await page.goto(`/beta/reports/${id}?checkout=return&fixRequestId=${paid.fixRequestId}`);
  await expect(page.getByText("Payment confirmed").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy Fix Pack" })).toHaveCount(0);
  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("link", { name: "Download fix files (.zip)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy Fix Pack" })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download fix files (.zip)" }).click();
  expect((await download).suggestedFilename()).toBe("acme-widgets.example-fix-kit-2026-10-12.zip");

  await page.goto("/beta/billing");
  const fixPacks = page.locator("section", { has: page.getByRole("heading", { name: "Fix Packs" }) });
  await expect(fixPacks.getByRole("heading", { name: "acme-widgets.example" })).toBeVisible();
  await expect(fixPacks.getByText("Payment confirmed").first()).toBeVisible();
});

test("a Fix Pack owner connects GitHub and gets the fixes as a pull request @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "github");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.route("https://test.dodopayments.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Dodo</title><h1>Dodo test checkout</h1>" })
  );
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".paid-panel").getByRole("button", { name: "Buy Fix Pack" }).click();
  await expect(page.getByRole("heading", { name: "Dodo test checkout" })).toBeVisible();
  const paid = await (await request.post("/__e2e/dodo/pay", { data: { ownerEmail: email } })).json();

  await page.route("https://github.com/apps/seo-fix-kit-e2e/installations/new?**", (route) => {
    const state = new URL(route.request().url()).searchParams.get("state");
    return route.fulfill({
      status: 302,
      headers: {
        location: `${new URL(page.url()).origin}/api/github/callback?code=e2e-code&state=${state}&setup_action=install`
      }
    });
  });
  await page.goto(`/beta/reports/${id}?checkout=return&fixRequestId=${paid.fixRequestId}`);
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}\\?github=connected$`));
  await expect(page.getByText("GitHub is connected.")).toBeVisible();
  await expect(page.getByLabel("Repository")).toHaveValue("4242");

  await page.getByRole("button", { name: "Open pull request" }).click();
  await expect(page.getByText(/^Pull request #\d+ is open on acme\/widgets-site\./)).toBeVisible();
  await expect(page.getByText(/It edits 1 page template \(index\.html\)\./)).toBeVisible();
  await expect(page.getByRole("link", { name: /^acme\/widgets-site #\d+$/ })).toBeVisible();
  const section = page.getByRole("region", { name: "Fix files" });
  await section.screenshot({ path: testInfo.outputPath("github-pull-request.png") });

  const [pull] = await (await request.get(`/__e2e/github/pulls?report=${encodeURIComponent(id)}`)).json();
  expect(pull.base).toBe("main");
  expect(pull.head).toMatch(/^seo-fix-kit\/acme-widgets-example-/);
  expect(pull.body).toContain("Fix checklist");
  expect(pull.body).toContain("- `index.html`: sets the meta description");
  const home = pull.tree.find((entry) => entry.path === "index.html");
  expect(home.content).toContain('<meta name="description" content="Acme Widgets builds hand-finished widgets');
  expect(home.content).toContain("<title>Acme Widgets</title>");
});

test("in the new look a Fix Pack owner connects GitHub from the Repair board and gets the fixes as a pull request", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "github-nl");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.route("https://github.com/apps/seo-fix-kit-e2e/installations/new?**", (route) => {
    const state = new URL(route.request().url()).searchParams.get("state");
    return route.fulfill({
      status: 302,
      headers: {
        location: `${new URL(page.url()).origin}/api/github/callback?code=e2e-code&state=${state}&setup_action=install`
      }
    });
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  await section.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}\\?github=connected`));
  await expect(
    page.getByRole("heading", { level: 1, name: "Repair board" }),
    "the return lands back on the board"
  ).toBeVisible();
  await expect(section.getByText("GitHub is connected.")).toBeVisible();
  await section.getByRole("button", { name: "Open pull request" }).click();
  await expect(section.getByText(/^Pull request #\d+ is open on acme\/widgets-site\./)).toBeVisible();
  await expect(section.getByRole("link", { name: /^acme\/widgets-site #\d+$/ })).toBeVisible();
  const [pull] = await (await request.get(`/__e2e/github/pulls?report=${encodeURIComponent(id)}`)).json();
  expect(pull.base).toBe("main");
});

test("in teaser mode a buyer sees a locked report, pays once, and gets every fix @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "teaser");
  await page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });
  await signIn(page, request, email);
  const linkProfile = {
    status: "ready",
    target: { domain: "acme-widgets.example", authority: 21, referringDomains: 40, topReferringDomains: [] },
    competitors: [{ domain: "rival-widgets.com", authority: 48, referringDomains: 300, topReferringDomains: [] }],
    linkGap: [
      { domain: "widget-reviews.net", authority: 62, linksTo: ["rival-widgets.com"] },
      { domain: "makers-weekly.org", authority: 44, linksTo: ["rival-widgets.com"] }
    ]
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, linkProfile } })).json();

  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("heading", { name: "We found 6 problems on acme-widgets.example" })).toBeVisible();
  await expect(page.getByText("sites are worth asking for a link")).toBeVisible();
  await expect(page.getByText("widget-reviews.net")).toHaveCount(0);
  await page
    .getByText("sites are worth asking for a link")
    .screenshot({ path: testInfo.outputPath("teaser-link-opportunities.png") });
  await expect(page.locator(".teaser-title", { hasText: "Missing meta description" }).first()).toBeVisible();
  await expect(page.locator(".finding-row-title", { hasText: "Missing meta description" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Download fix files (.zip)" })).toHaveCount(0);

  await expect(
    page.getByRole("heading", { name: /^Fix the \d+ (critical )?problems? on acme-widgets\.example$/ })
  ).toBeVisible();
  await page.route("https://test.dodopayments.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Dodo checkout</title><h1>Dodo</h1>" })
  );
  await page.getByRole("button", { name: /^Unlock (all \d+ fixes|the fix)$/ }).click();
  await expect(page).toHaveURL(/^https:\/\/test\.dodopayments\.com\/session\/cs_e2e_\d+$/);
  const paid = await (await request.post("/__e2e/dodo/pay", { data: { ownerEmail: email } })).json();
  expect(paid).toMatchObject({ received: true, paid: true });

  await page.goto(`/beta/reports/${id}?checkout=return&fixRequestId=${paid.fixRequestId}`);
  await expect(page.getByText("Payment confirmed").first()).toBeVisible();
  await expect(page.locator(".finding-row-title", { hasText: "Missing meta description" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download fix files (.zip)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy Fix Pack" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Unlock (all \d+ fixes|the fix)$/ })).toHaveCount(0);
});

test("a Pro customer sees their plan payments in Billing and downloads a receipt @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "pro-payer");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, subscription: true } });

  await page.goto("/beta/billing");
  const history = page.locator("section", { has: page.getByRole("heading", { name: "Payment history" }) });
  const rows = history.getByRole("row").filter({ hasText: "Pro, monthly" });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("$99.00");
  await expect(rows.first()).toContainText("Plan");
  const download = page.waitForEvent("download");
  await rows.first().getByRole("link", { name: "Receipt" }).click();
  expect((await download).suggestedFilename()).toMatch(/^receipt-pay_e2e_1_sub_e2e.*\.pdf$/);
  await expect(history.getByText(/didn.t load from Dodo/)).toHaveCount(0);
});
