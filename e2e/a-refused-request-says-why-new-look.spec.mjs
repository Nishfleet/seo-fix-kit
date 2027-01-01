import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const RUNNING = "You already have 3 audits running. Wait for one to finish before starting another.";
const BUSY = "Too many requests. Wait a minute and try again.";
const refuse = (error, status = 429) => ({ status, json: { error } });

test("a refused audit says why and does not blame the site", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "audit-refused"));
  await page.route("**/api/audit", (route) =>
    route.request().method() === "POST" ? route.fulfill(refuse(RUNNING)) : route.continue()
  );
  await page.goto("/beta?look=new#new-audit");
  await page.locator("#audit-url").fill("https://fernway.example/");
  await page.getByRole("button", { name: "Run an audit" }).click();

  await expect(page.getByRole("heading", { name: "This audit didn’t start" })).toBeVisible();
  await expect(page.getByText(RUNNING)).toBeVisible();
  await expect(page.getByText("Open the address in a browser to check it loads.")).toHaveCount(0);
  await expect(page.getByText("blocks automated browsers")).toHaveCount(0);
});

test("a refused progress check says so and does not blame the site", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "audit-untracked"));
  await page.route("**/api/audit", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { ok: true, mode: "queued", jobId: "job-refused" } })
      : route.continue()
  );
  await page.route("**/api/audit/jobs/job-refused", (route) => route.fulfill(refuse(BUSY, 403)));
  await page.goto("/beta?look=new#new-audit");
  await page.locator("#audit-url").fill("https://fernway.example/");
  await page.getByRole("button", { name: "Run an audit" }).click();

  await expect(page.getByRole("heading", { name: "We couldn’t check on this audit" })).toBeVisible();
  await expect(page.getByText(BUSY)).toBeVisible();
  await expect(page.getByText("blocks automated browsers")).toHaveCount(0);
});

test("a refused report says why, not that the page broke", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "report-refused");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.route(`**/api/reports/${id}`, (route) => route.fulfill(refuse(BUSY)));
  await page.goto(`/beta/reports/${id}?look=new`);

  await expect(page.getByRole("heading", { name: "This didn’t load" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(BUSY)).toBeVisible();
  await expect(page.getByText("hit a problem on our side")).toHaveCount(0);
});

test("a site's refused reports say why they did not load", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "site-refused");
  await signIn(page, request, email);
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.route(/\/api\/reports[/?]/, (route) => route.fulfill(refuse(BUSY)));
  await page.goto("/beta/sites/acme-widgets.example?look=new");
  const latest = page.getByRole("alert").filter({ hasText: "The latest report didn’t load." });
  await expect(latest).toContainText(BUSY, { timeout: 15_000 });

  await page.getByRole("tab", { name: /^Reports/ }).click();
  const list = page.getByRole("alert").filter({ hasText: "This site’s reports didn’t load." });
  await expect(list).toContainText(BUSY, { timeout: 15_000 });
});

test("a refused do-not-contact list says why it did not load", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "dnc-refused");
  const reason = "Your workspace owner hasn’t let you see this list.";
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const linkProfile = {
    status: "ready",
    builtAt: "2026-11-01T00:00:00Z",
    source: "Common Crawl web graph",
    target: { domain: "acme-widgets.example", authority: 21, referringDomains: 40, rank: 0, topReferringDomains: [] },
    competitors: [
      { domain: "rival-widgets.com", authority: 48, referringDomains: 300, rank: 0, topReferringDomains: [] }
    ],
    linkGap: [{ domain: "widget-reviews.net", authority: 62, linksTo: ["rival-widgets.com"] }]
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, linkProfile } })).json();
  await page.route("**/api/outreach/do-not-contact", (route) => route.fulfill(refuse(reason, 403)));
  await page.goto(`/beta/reports/${id}?look=new&panel=links#insights`);
  await expect(page.getByText(reason)).toBeAttached({ timeout: 15_000 });
});
