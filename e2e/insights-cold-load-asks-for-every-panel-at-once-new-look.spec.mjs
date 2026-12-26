import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

const PANELS = [
  "CallRailPanel",
  "CompetitorPlaybookPanel",
  "ContentInventoryPanel",
  "ContentScorePanel",
  "MigrationPanel",
  "ResearchPanel",
  "DataAssetsPanel",
  "PostStackPanel",
  "ReviewRequestPanel",
  "ReviewSources",
  "ProofPanel",
  "ContentPolicyPanel"
];

test("a cold load of Insights asks for every panel's code together, not one panel after another", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "insights-code-at-once");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  /** @type {Map<string, number>} */
  const asked = new Map();
  page.on("request", (sent) => {
    const name = /\/assets\/([A-Za-z]+)-[\w-]+\.js$/.exec(sent.url())?.[1];
    if (name && PANELS.includes(name) && !asked.has(name)) asked.set(name, Date.now());
  });
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  await expect(page.locator("#report-panel-insights section:not([hidden])").first()).toBeVisible();
  expect([...asked.keys()].sort(), "every panel this report shows was fetched").toEqual([...PANELS].sort());
  const times = [...asked.values()];
  expect(
    Math.max(...times) - Math.min(...times),
    "ms between asking for the first panel's code and the last"
  ).toBeLessThan(150);
});
