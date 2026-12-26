import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const PROOF = { ok: true, connected: true, impact: [], splitTests: [], goals: [] };
const OFFER = { name: "Start a split test" };
const title = (page) => ({ pageUrl: `https://split.example/${page}`, key: "title", value: "A better title" });

test("a split test is offered only when there is something to test and something to measure it with", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "split-offer");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  let connected = true;
  let candidates = [];
  await page.route(`**/api/reports/${id}/proof`, (route) => route.fulfill({ json: { ...PROOF, connected } }));
  await page.route(`**/api/reports/${id}/cms-fixes`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), candidates } });
  });
  const insights = page.locator("#report-panel-insights");
  const open = async () => {
    await page.goto(`/beta/reports/${id}#insights`);
    await page.reload();
    await expect(insights.getByRole("heading", { name: "Split tests" })).toBeVisible({ timeout: 25_000 });
  };

  await open();
  await expect(insights.getByText(/needs title or description fixes on at least two pages/)).toBeVisible();
  await expect(insights.getByRole("button", OFFER)).toHaveCount(0);

  candidates = [title("a"), title("b")];
  await open();
  await expect(insights.getByRole("button", OFFER)).toBeVisible();

  connected = false;
  await open();
  await expect(insights.getByText(/measured with Google Search Console data/)).toBeVisible();
  await expect(insights.getByRole("button", OFFER)).toHaveCount(0);
});
