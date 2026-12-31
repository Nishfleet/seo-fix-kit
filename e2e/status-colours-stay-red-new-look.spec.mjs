import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {string} token the colour token to resolve */
const tokenColour = (page, token) =>
  page.locator("main").evaluate((main, name) => {
    const probe = main.appendChild(document.createElement("span"));
    probe.style.color = `var(${name})`;
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);

/** @param {import("@playwright/test").APIRequestContext} request */
async function seedSite(request, email, host, scores) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, score] of scores.entries()) {
    const daysAgo = (scores.length - 1 - index) * 7 + 1;
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` }
    });
  }
}

test("a field error inside a connection drawer is red, not helper grey", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "drawer-error-red");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "drawer-error.example", [70]);
  await page.goto("/beta/sites/drawer-error.example#connections");
  await page
    .getByRole("button", { name: /Microsoft Clarity/ })
    .first()
    .click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Connect Clarity" }).click();
  const error = drawer.getByText("Clarity API token is required.");
  await expect(error).toHaveCSS("color", await tokenColour(page, "--bad"));
});

test("a fall since the last check is red on Home", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "home-fall-red");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "falls.example", [80, 70]);
  await seedSite(request, email, "rises.example", [60, 66]);
  await page.goto("/beta");
  const changes = page.locator(".nl-home-changes li");
  const bad = await tokenColour(page, "--bad");
  await expect(changes.filter({ hasText: "falls.example" }).locator(".nl-home-tag")).toHaveCSS("color", bad);
  await expect(changes.filter({ hasText: "rises.example" }).locator(".nl-home-tag")).not.toHaveCSS("color", bad);
});

test("a failed audit is marked with the warning tone", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "failed-audit-tone");
  await signIn(page, request, email, { look: "new" });
  const job = { id: "job-tone", targetHost: "fernway.example", targetUrl: "https://fernway.example/", maxPages: 1 };
  await page.route("**/api/audit", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { ok: true, mode: "queued", jobId: job.id } })
      : route.continue()
  );
  await page.route("**/api/audit/jobs/job-tone", (route) =>
    route.fulfill({ json: { ok: true, job: { ...job, status: "failed", error: "It didn’t answer." } } })
  );
  await page.goto("/beta?look=new#new-audit");
  await page.locator("#audit-url").fill(job.targetUrl);
  await page.getByRole("button", { name: "Run an audit" }).click();
  const heading = page.getByRole("heading", { name: "The audit of fernway.example didn’t finish", exact: true });
  const mark = heading.locator("[aria-hidden='true']");
  await expect(mark).toBeVisible();
  await expect(mark).toHaveCSS("color", await tokenColour(page, "--warn-ink"));
});

test("the Integrations loading shape draws a bar where each row's words will be", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "integration-bars");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/developers/integrations");
  await expect(page.locator(".integrations-list li").first()).toBeVisible();
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/api/gohighlevel", async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading integrations" });
  const row = loading.locator("li").first();
  const bars = row.locator(".nl-unseen-word");
  await expect(bars).toHaveCount(4);
  for (const bar of await bars.all()) {
    await expect(bar).toBeVisible();
    await expect(bar).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(bar).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  }
  await expect(loading.locator("ul")).toHaveAttribute("aria-hidden", "true");
  await expect(loading.locator("ul")).toHaveAttribute("inert", "");
  release();
  await expect(loading).toHaveCount(0);
});
