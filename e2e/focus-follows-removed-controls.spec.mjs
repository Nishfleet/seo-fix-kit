import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";
import { busyReport, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} control */
async function press(control) {
  await control.focus();
  await control.press("Enter");
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function paidReport(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return id;
}

test("adding a suggested question, loading ask figures and adding a note's question keep focus in the list", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "removed-ai");
  const ideaRows = ["Which widget lasts longest?", "How do I clean a widget?"].map((text) => ({
    text,
    source: "search"
  }));
  await page.route("**/ideas", (route) => route.fulfill({ json: { ok: true, ideas: ideaRows, branded: [] } }));
  await page.route("**/prompt-volumes", (route) => route.fulfill({ json: { ok: true, volumes: [] } }));
  await page.goto("/beta/ai-visibility?look=new&view=settings");
  const drawer = page.getByRole("dialog");

  await press(drawer.getByRole("button", { name: "Suggest questions" }));
  const ideas = drawer.getByRole("group", { name: "Suggested questions" });
  const adds = ideas.getByRole("button", { name: "Add", exact: true });
  await expect(adds.first()).toBeVisible();
  await press(ideas.getByRole("button", { name: /Show how often people ask AI/ }));
  await expect(ideas.getByRole("list", { name: "Suggested questions" })).toBeFocused();
  await press(adds.first());
  await expect(adds).toHaveCount(1);
  await expect(adds.first()).toBeFocused();

  await press(drawer.getByRole("button", { name: "Find questions in call notes" }));
  const field = drawer.getByLabel("Paste sales-call notes, support tickets or reviews");
  await field.fill("Can a widget survive a fall?\nDo widgets come with a warranty?");
  await press(drawer.getByRole("button", { name: "Find questions", exact: true }));
  const fromNotes = drawer
    .getByRole("list", { name: "Questions from your notes" })
    .getByRole("button", { name: "Add" });
  await press(fromNotes.first());
  await expect(fromNotes).toHaveCount(1);
  await expect(fromNotes).toBeFocused();
});

test("cancelling the ignore form returns focus to the button that opened it", async ({ page, request }, testInfo) => {
  const id = await paidReport(page, request, testInfo, "removed-ignore");
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  const opener = drawer.getByRole("button", { name: "Ignore this problem" });
  await drawer.getByText("More details").click();
  await press(opener);
  await press(drawer.getByRole("button", { name: "Cancel", exact: true }));
  await expect(opener).toBeFocused();
});

test("disconnecting a tracker leaves focus on the panel it was in", async ({ page, request }, testInfo) => {
  await paidReport(page, request, testInfo, "removed-tracker");
  let connected = true;
  await page.route("**/api/trackers", (route) =>
    route.fulfill({
      json: {
        ok: true,
        available: true,
        providers: { github: { label: "GitHub", fields: [] }, linear: { label: "Linear", fields: [] } },
        trackers: connected ? [{ provider: "linear", label: "Orbit team" }] : []
      }
    })
  );
  await page.route("**/api/trackers/linear", (route) => {
    connected = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/beta/sites/orbitbikes.example?look=new#connections");
  await page.getByText("Issue trackers and Google Sheets").click();
  const panel = page.getByRole("region", { name: "Put these problems where your team already works" });
  await press(panel.getByRole("button", { name: "Disconnect" }));
  await expect(panel.getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  await expect(panel).toBeFocused();
});

test("dismissing the passkey line moves focus to the page", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "removed-banner");
  await page.goto("/beta?look=new");
  await press(page.getByRole("region", { name: "Sign in without email" }).getByRole("button", { name: "Dismiss" }));
  await expect(page.getByRole("main")).toBeFocused();
});

test("withdrawing a proposal keeps focus in the proposals list", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "removed-proposal");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const proposal = (id, title) => ({
    id,
    title,
    host: "orbit.example",
    price: "$500",
    billing: "once",
    items: 3,
    createdAt: "2026-12-01T00:00:00.000Z",
    url: `https://seofixkit.example/p/${id}`
  });
  let rows = [proposal("one", "Spring plan"), proposal("two", "Autumn plan")];
  await page.route("**/api/agency/proposals", (route) => route.fulfill({ json: { ok: true, proposals: rows } }));
  await page.route("**/api/agency/proposals/one", (route) => {
    rows = rows.slice(1);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/beta/agency?look=new&tab=proposals");
  const table = page.getByRole("table", { name: "Proposals" });
  const first = table.getByRole("row", { name: /Spring plan/ });
  await first.locator("summary").click();
  await press(first.getByRole("button", { name: "Withdraw", exact: true }));
  await press(first.getByRole("button", { name: "Withdraw proposal" }));
  await expect(first).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.closest("table")?.getAttribute("aria-label"))).toBe(
    "Proposals"
  );
});

test("clearing a problem filter pill moves focus to the pill itself", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "removed-pill");
  const severity = page.locator(".rnl-toolbar summary", { hasText: "Severity" });
  await severity.click();
  await page.locator(".rnl-pill-option").nth(1).click();
  await press(page.getByRole("button", { name: "Clear Severity" }));
  await expect(severity).toBeFocused();
});

test("cancelling a plan cancellation returns focus to Cancel plan", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "removed-cancel-plan");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.route("**/api/billing/summary", async (route) => {
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), manageBilling: true } });
  });
  await page.route("**/api/billing/lifecycle*", (route) =>
    route.fulfill({
      json: {
        ok: true,
        plan: {
          name: "Pro",
          status: "active",
          interval: "month",
          provider: "dodo",
          cancellable: true,
          renewsAt: "2027-02-01T00:00:00.000Z"
        },
        reasons: [{ value: "price", label: "Too expensive" }],
        offers: {}
      }
    })
  );
  await page.goto("/beta/billing?look=new");
  const opener = page.getByRole("button", { name: "Cancel plan", exact: true });
  await press(opener);
  await expect(page.getByRole("heading", { name: "Cancel Pro?" })).toBeFocused();
  await press(page.locator(".plan-cancel").getByRole("button", { name: "Keep my plan" }));
  await expect(opener).toBeFocused();
});
