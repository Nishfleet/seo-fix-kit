import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function trackedSite(
  page,
  request,
  testInfo,
  tag,
  { host = "acme-widgets.example", competitors = "globex.com, initech.io" } = {}
) {
  test.slow();
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill(host);
  await page.getByLabel(/Competitors/).fill(competitors);
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("button", { name: "Start tracking" })).toBeHidden();
  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
  const table = page.getByRole("table", { name: "Each question, per engine" });
  await expect(async () => {
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
    await page.goto("/beta/ai-visibility?look=new");
    await expect(table).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 45000 });
}

async function openView(page, name) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await page
    .getByRole("dialog", { name: "Insights" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

const unnamedSite = (page, request, testInfo, tag) =>
  trackedSite(page, request, testInfo, tag, { host: "orbitbikes.example", competitors: "Velocity Cycles, Trailhaus" });

test("Scores and trend says plainly when no answer names you and labels both filters' first choice", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-drawer-zero");
  const scores = await openView(page, "Scores and trend");
  await expect(scores).not.toContainText("Questions that name you: 0%");
  await expect(scores).toContainText("Branded questions: no answer names you yet.");
  const firsts = await scores
    .locator(".aiv-segment-controls [role=group]")
    .evaluateAll((groups) => groups.map((group) => group.querySelector("button").innerText.trim()));
  expect(firsts).toEqual(["All", "All intents"]);
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect(intent.getByRole("button", { name: "Informational" })).toBeVisible();
  if (isMobile)
    expect(await intent.evaluate((group) => group.scrollWidth <= group.clientWidth + 1 && group.clientWidth > 0)).toBe(
      true
    );
});

test("Competitors puts its Export on the Share of voice heading row", async ({ page, request }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-drawer-export");
  const competitors = await openView(page, "Competitors");
  const heading = competitors.getByRole("heading", { level: 3, name: "Share of voice" });
  await expect(heading).toBeVisible();
  const exportButton = competitors.locator(".table-export-summary").first();
  const [head, button] = await Promise.all([heading.boundingBox(), exportButton.boundingBox()]);
  const middle = (rect) => (rect ? rect.y + rect.height / 2 : 0);
  expect(Math.abs(middle(head) - middle(button))).toBeLessThan(12);
  expect((button?.x || 0) > (head?.x || 0)).toBe(true);
});
