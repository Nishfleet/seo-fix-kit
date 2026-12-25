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

test("without Agency Workspace the Share tab says branding and proposals come with it, with no proposal form @old-look", async ({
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

test("with Agency Workspace the Share tab offers the proposal form and drops the branding pitch @old-look", async ({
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

test("Share this win lands on the client report's Create link, with the score badge below the client section @old-look", async ({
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

test("in the new look the score card offers Share this win after a gain, and it lands on Create link", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-win-new");
  await signIn(page, request, email, { look: "new" });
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
  await page.goto(`/beta/reports/${id}?look=new`);
  await page
    .getByRole("region", { name: "Score and what to fix first" })
    .getByRole("button", { name: "Share this win" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Share and white-label" })).toBeVisible();
  await expect(page.locator("#report-panel-share").getByRole("button", { name: "Create link" })).toBeFocused();
});

test("the new-look score card names the fixes that move the score even when the saved plan lists none of the open problems", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "score-steps");
  await signIn(page, request, email, { look: "new" });
  const id = await seedReport(request, {
    ownerEmail: email,
    score: 48,
    repairPlan: [{ priority: 1, severity: "critical", title: "A problem fixed since the plan was made", fix: "Done." }]
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  const card = page.getByRole("region", { name: "Score and what to fix first" });
  await expect(card.getByText(/moves the score on its own/)).toHaveCount(0);
  await expect(card.locator(".rnl-steps li").filter({ hasText: /^Fix 1/ })).toContainText(/\+\d+/);
  await expect(
    page.getByRole("region", { name: "Score and what to fix first" }).getByRole("button", { name: "Share this win" })
  ).toHaveCount(0);
});

test("in the new look, without Agency Workspace, Share lists proposals and branding as coming with it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-locked-new");
  await signIn(page, request, email, { look: "new" });
  const id = await seedReport(request, { ownerEmail: email, score: 48 });
  await page.goto(`/beta/reports/${id}#share`);
  const more = page.getByRole("region", { name: "More ways to share" });
  await expect(more.getByRole("button", { name: /^Proposal/ })).toContainText("Comes with Agency Workspace");
  await expect(more.getByRole("button", { name: /^Branding/ })).toContainText("Comes with Agency Workspace");
  await more.getByRole("button", { name: /^Proposal/ }).click();
  const proposal = page.getByRole("dialog", { name: "Proposal" }).getByRole("region", { name: "Make a proposal" });
  await expect(proposal).toContainText("Comes with Agency Workspace.");
  await expect(proposal.getByRole("link", { name: "Choose it under Billing" })).toHaveAttribute(
    "href",
    "/beta/billing"
  );
  await expect(proposal.getByLabel("Price")).toHaveCount(0);
  await expect(proposal.getByRole("button", { name: "Create proposal" })).toHaveCount(0);
});

test("in the new look, with Agency Workspace, Share opens the proposal form and drops the branding pitch", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-agency-new");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seedReport(request, { ownerEmail: email, score: 48 });
  await page.goto(`/beta/reports/${id}#share`);
  const more = page.getByRole("region", { name: "More ways to share" });
  await expect(more.getByRole("button", { name: /^Branding/ })).not.toContainText("Comes with Agency Workspace");
  await more.getByRole("button", { name: /^Proposal/ }).click();
  const proposal = page.getByRole("dialog", { name: "Proposal" }).getByRole("region", { name: "Make a proposal" });
  await expect(proposal.getByRole("button", { name: "Create proposal" })).toBeVisible();
  await expect(proposal).not.toContainText("Comes with Agency Workspace");
});
