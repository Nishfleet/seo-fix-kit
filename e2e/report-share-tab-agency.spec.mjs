import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function seedReport(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

test("a locked report's header button says Get the fix files, not Download, until the files are unlocked", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "locked-label");
  await signIn(page, request, email);
  const id = await seedReport(request, { ownerEmail: email });
  await page.goto(`/beta/reports/${id}`);
  const header = page.locator(".report-header-actions > .app-button").first();
  await expect(header).toHaveText("Get the fix files");
  await expect(page.getByRole("button", { name: "Download fix files" })).toHaveCount(0);
});

test("without Agency Workspace the Share tab says branding and proposals come with it, with no proposal form", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-locked");
  await signIn(page, request, email);
  const id = await seedReport(request, { ownerEmail: email, score: 48 });
  await page.goto(`/beta/reports/${id}#share`);
  const branding = page.locator(".client-report-locked");
  await expect(branding).toContainText("Comes with Agency Workspace.");
  await expect(branding).not.toContainText("Fix Pack");
  await expect(branding.getByRole("link", { name: "Choose it under Billing" })).toHaveAttribute(
    "href",
    "/beta/billing"
  );

  const proposal = page.getByRole("region", { name: "Make a proposal" });
  await expect(proposal).toContainText("Comes with Agency Workspace.");
  await expect(proposal.getByRole("link", { name: "Choose it under Billing" })).toHaveAttribute(
    "href",
    "/beta/billing"
  );
  await expect(proposal.getByLabel("Price")).toHaveCount(0);
  await expect(proposal.getByRole("button", { name: "Create proposal" })).toHaveCount(0);
});

test("with Agency Workspace the Share tab offers the proposal form and drops the branding pitch", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-agency");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seedReport(request, { ownerEmail: email, score: 48 });
  await page.goto(`/beta/reports/${id}#share`);
  const proposal = page.getByRole("region", { name: "Make a proposal" });
  await expect(proposal.getByRole("button", { name: "Create proposal" })).toBeVisible();
  await expect(proposal).not.toContainText("Comes with Agency Workspace");
  await expect(page.locator(".client-report-locked")).toHaveCount(0);
});

test("Share this win lands on the client report's Create link, with the score badge below the client section", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-win");
  await signIn(page, request, email);
  const id = await seedReport(request, {
    ownerEmail: email,
    score: 48,
    reportDelta: {
      status: "ready",
      summary: { scoreDelta: 28, issuesDelta: -2, fixedIssuesCount: 2, newIssuesCount: 0, persistentIssuesCount: 3 },
      fixedIssues: [{ title: "Missing meta description", severity: "warning" }],
      newIssues: []
    }
  });
  await page.goto(`/beta/reports/${id}`);
  await page
    .getByRole("region", { name: "Change since your last check" })
    .getByRole("button", { name: "Share this win" })
    .click();
  await expect(page.getByRole("tab", { name: "Share" })).toHaveAttribute("aria-selected", "true");
  const create = page.locator(".client-report-panel").getByRole("button", { name: "Create link" });
  await expect(create).toBeFocused();
  await expect(create).toBeInViewport();
  const top = (locator) => locator.evaluate((element) => element.getBoundingClientRect().top);
  const client = page.getByRole("heading", { name: /^Share this report with a client/ });
  const badge = page.getByRole("heading", { name: "Show off your score" });
  await expect.poll(async () => (await top(badge)) - (await top(client))).toBeGreaterThan(0);
});
