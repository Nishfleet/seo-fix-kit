import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const stagedRun = (site) => ({
  id: "run-staged",
  reportId: "r",
  status: "awaiting_approval",
  applied: 0,
  kept: 0,
  rolledBack: 0,
  createdAt: new Date().toISOString(),
  detail: {
    staged: [
      { pageUrl: `${site}/`, key: "description", before: null, after: "Hand-finished widgets, made in small batches." },
      { pageUrl: `${site}/about`, key: "title", before: "About", after: "About Acme | Hand-finished widgets" }
    ],
    skipped: 0
  }
});

test("Autopilot shows staged fixes with before and after, and applies them only on approval, in both looks", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "autopilot-ask");
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `${site}/` } })
  ).json();
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    return route.fulfill({
      status: 302,
      headers: { location: new URL(success.pathname + success.search, page.url()).href }
    });
  });
  let approvals = 0;
  const view = (runs) => ({
    ok: true,
    included: true,
    siteHost: new URL(site).hostname,
    kinds: [{ id: "descriptions", label: "Meta descriptions" }],
    settings: {
      enabled: true,
      connectionId: "c",
      publish: true,
      kinds: ["descriptions"],
      maxChanges: 20,
      askFirst: true,
      pausedReason: "",
      lastRunAt: ""
    },
    runs
  });
  await page.route(`**/api/reports/${id}/autopilot`, (route) => route.fulfill({ json: view([stagedRun(site)]) }));
  await page.route(`**/api/reports/${id}/autopilot/runs/run-staged/approve`, (route) => {
    approvals += 1;
    return route.fulfill({
      json: view([
        { ...stagedRun(site), id: "run-kept", status: "kept", applied: 2, kept: 2 },
        { ...stagedRun(site), status: "approved" }
      ])
    });
  });

  for (const look of NEW_LOOK_ON ? ["new"] : ["old", "new"]) {
    await page.goto(`/beta/reports/${id}?look=${look}`);
    if (look === "new") {
      await page.locator(".report-header").getByLabel("More actions").click();
      await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
    }
    const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
    // The first look visited connects WordPress; with the switch on, only the new look runs.
    if (look === "old" || NEW_LOOK_ON) await panel.getByRole("button", { name: "Connect WordPress" }).click();
    const staged = panel.getByRole("region", { name: "Fixes waiting for your approval" });
    await expect(staged.getByText("2 fixes are ready to approve."), `${look} look`).toBeVisible();
    await expect(staged.getByText("Nothing has changed on your site yet.")).toBeVisible();
    await expect(staged.getByText("Hand-finished widgets, made in small batches.")).toBeVisible();
    await expect(staged.getByText("About Acme | Hand-finished widgets")).toBeVisible();
    await expect(panel.getByRole("checkbox", { name: "Ask me before changing the site" })).toBeChecked();
    const kinds = panel.getByRole("group", { name: "What Autopilot may change" });
    await expect(kinds, `${look} look`).toHaveCSS("border-top-width", "0px");
    const toggle = panel.getByRole("button", { name: "Turn Autopilot off" });
    const ask = panel.getByText("Ask me before changing the site");
    const gap = (await toggle.boundingBox()).y - ((await ask.boundingBox()).y + (await ask.boundingBox()).height);
    expect(gap, `${look} look keeps the off button clear of the choices`).toBeGreaterThanOrEqual(8);
    await expect(panel.locator(".cms-applications strong").first()).toHaveText(/^\d{1,2} [A-Z][a-z]{2,} \d{4}$/);
    await staged.screenshot({ path: testInfo.outputPath(`autopilot-staged-${look}.png`) });
    await staged.getByRole("button", { name: "Approve 2 fixes" }).click();
    await expect(panel.getByText("Every change checked live")).toBeVisible();
    await expect(panel.getByRole("region", { name: "Fixes waiting for your approval" })).toHaveCount(0);
  }
  expect(approvals).toBe(NEW_LOOK_ON ? 1 : 2);
});
