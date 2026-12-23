import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "../fixtures.mjs";

const HOSTS = [
  ["orbitbikes.example", [61, 60, 59, 58, 53]],
  ["fernway-supply.example", [66, 68, 69, 70, 71]],
  ["a-very-long-client-domain-name-for-wrapping-checks.example", [70, 72, 74, 76, 78]]
];

async function signIn(page, request, email) {
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

async function look(page, testInfo, name) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0));
  const overflow = await page.evaluate(() => {
    const root = document.scrollingElement || document.documentElement;
    const wide = [...document.querySelectorAll("body *")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.right > window.innerWidth + 1 &&
          !element.closest("[data-scrolls], .table-scroll, pre, [role='tablist']")
        );
      })
      .slice(0, 5)
      .map((element) => `${element.tagName.toLowerCase()}.${String(element.className).split(" ")[0]}`);
    return { scroll: root.scrollWidth - window.innerWidth, wide };
  });
  await testInfo.attach(`${name}.png`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  expect
    .soft(overflow.scroll, `${name}: the page scrolls sideways (${overflow.wide.join(", ")})`)
    .toBeLessThanOrEqual(1);
  expect.soft(await page.getByRole("heading", { level: 1 }).count(), `${name}: one page title`).toBeGreaterThan(0);
}

test("every new-look screen holds its layout in this browser", async ({ page, request }, testInfo) => {
  const fresh = uniqueEmail(testInfo, "browsers-empty");
  await signIn(page, request, fresh);
  await look(page, testInfo, "empty-home");
  for (const [name, path] of [
    ["empty-reports", "/beta/reports"],
    ["empty-sites", "/beta/sites"],
    ["empty-ai", "/beta/ai-visibility"]
  ]) {
    await page.goto(path);
    await look(page, testInfo, name);
  }

  const email = uniqueEmail(testInfo, "browsers");
  await page.context().clearCookies();
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  let reportId = "";
  for (const [host, scores] of HOSTS) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    for (let i = 0; i < scores.length; i += 1) {
      const { id } = await (
        await request.post("/__e2e/reports", {
          data: {
            ownerEmail: email,
            score: scores[i],
            daysAgo: (scores.length - 1 - i) * 7,
            reportUrl: `https://${host}/`
          }
        })
      ).json();
      if (host === HOSTS[0][0]) reportId = id;
    }
  }

  const screens = [
    ["home", "/beta"],
    ["reports", "/beta/reports"],
    ["report", `/beta/reports/${reportId}`],
    ["sites", "/beta/sites"],
    ["site", "/beta/sites/orbitbikes.example"],
    ["site-long-domain", `/beta/sites/${HOSTS[2][0]}`],
    ["ai", "/beta/ai-visibility"],
    ["clients", "/beta/agency"],
    ["prospects", "/beta/agency?tab=prospects"],
    ["proposals", "/beta/agency?tab=proposals"],
    ["developers", "/beta/developers"],
    ["settings", "/beta/settings/general"],
    ["billing", "/beta/settings/billing"],
    ["security", "/beta/settings/security"],
    ["not-found", "/beta/no-such-page"]
  ];
  for (const [name, path] of screens) {
    await page.goto(path);
    await look(page, testInfo, name);
  }

  await page.goto(`/beta/reports/${reportId}`);
  const tabs = page.getByRole("tab");
  const count = await tabs.count();
  for (let i = 1; i < count; i += 1) {
    await tabs.nth(i).click();
    await look(page, testInfo, `report-tab-${i}`);
  }

  await page.goto(`/beta/reports/${reportId}`);
  await page.getByRole("tab").first().click();
  const problem = page.getByRole("row").filter({ hasText: /\+\d+/ }).first();
  if (await problem.count()) {
    await problem.click({ timeout: 10_000 });
    await expect(page.getByRole("dialog")).toBeVisible();
    await testInfo.attach("problem-panel.png", { body: await page.screenshot(), contentType: "image/png" });
    await page.keyboard.press("Escape");
  }

  await page.goto("/beta");
  await page.keyboard.press(testInfo.project.name.startsWith("safari") ? "Meta+k" : "Control+k");
  await page.waitForTimeout(300);
  await testInfo.attach("search.png", { body: await page.screenshot(), contentType: "image/png" });
});
