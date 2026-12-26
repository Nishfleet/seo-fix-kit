import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 */
function siteFor(testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  return { email, site };
}

/** @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} site
 */
async function seedWordPressReport(request, email, site) {
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        reportUrl: `${site}/`,
        pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
      }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  return id;
}

/** @param {import("@playwright/test").Page} page
 * @param {string} site
 */
async function fakeWordPressApproval(page, site) {
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    const local = new URL(success.pathname + success.search, page.url());
    return route.fulfill({ status: 302, headers: { location: local.href } });
  });
}

/** The old look applies fixes on the report itself; the new look keeps them on the Repair board.
 * @param {import("@playwright/test").Page} page
 * @param {string} id
 * @param {string} look
 */
async function openApplyFixes(page, id, look) {
  await page.goto(`/beta/reports/${id}${look === "new" ? "?look=new" : ""}`);
  if (look === "new") {
    await page.locator(".report-header").getByLabel("More actions").click();
    await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
  }
  return page.getByRole("region", { name: "Apply fixes in your CMS" });
}

for (const look of ["old", "new"]) {
  test(`a WordPress site shows only the WordPress card with other CMSs folded (${look} look)${look === "old" ? " @old-look" : ""}`, async ({
    page,
    request
  }, testInfo) => {
    const { email, site } = siteFor(testInfo, `cms-wp-${look}`);
    await signIn(page, request, email);
    const id = await seedWordPressReport(request, email, site);

    const panel = await openApplyFixes(page, id, look);
    await expect(panel.getByRole("button", { name: "Connect WordPress" })).toBeVisible();
    await expect(panel.getByText("This site runs on WordPress.")).toBeVisible();
    const other = panel.locator("details.cms-other-cms");
    await expect(other).not.toHaveAttribute("open", "");
    await expect(panel.getByRole("heading", { name: "Ghost" })).toBeHidden();
    await expect(panel.getByRole("button", { name: "Connect Contentful" })).toBeHidden();

    await other.getByText("Other CMS", { exact: true }).click();
    await expect(panel.getByRole("button", { name: "Connect Ghost" })).toBeVisible();
  });

  test(`once WordPress is connected the panel fits a phone, long schema lines included (${look} look)${look === "old" ? " @old-look" : ""}`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "the phone is the narrow case");
    const { email, site } = siteFor(testInfo, `cms-phone-${look}`);
    await signIn(page, request, email);
    const id = await seedWordPressReport(request, email, site);
    await fakeWordPressApproval(page, site);

    const panel = await openApplyFixes(page, id, look);
    await panel.getByRole("button", { name: "Connect WordPress" }).click();
    await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Site-wide schema" })).toBeVisible();
    expect(
      await panel.evaluate((element) => element.scrollWidth - element.clientWidth),
      "nothing in the panel is wider than the panel, so nothing is cut off"
    ).toBeLessThanOrEqual(1);
  });

  test(`after preview the apply count and the unticked count add up to the preview count (${look} look)${look === "old" ? " @old-look" : ""}`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the desktop run covers the counts");
    const { email, site } = siteFor(testInfo, `cms-count-${look}`);
    await signIn(page, request, email);
    const id = await seedWordPressReport(request, email, site);
    await fakeWordPressApproval(page, site);

    const panel = await openApplyFixes(page, id, look);
    await panel.getByRole("button", { name: "Connect WordPress" }).click();
    await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();

    const previewButton = panel.getByRole("button", { name: /^Preview \d+ fix/ });
    const previewCount = Number((await previewButton.textContent()).match(/\d+/)[0]);
    await previewButton.click();
    const applyButton = panel.getByRole("button", { name: /^Apply \d+ change/ });
    await expect(applyButton).toBeVisible();
    const applyCount = Number((await applyButton.textContent()).match(/\d+/)[0]);
    const unticked = previewCount - applyCount;
    expect(unticked).toBeGreaterThanOrEqual(0);
    if (unticked) await expect(panel.getByText(`${unticked} left unticked`, { exact: true })).toBeVisible();
    else await expect(panel.getByText(/left unticked/)).toHaveCount(0);

    await panel.locator(".cms-rows").getByRole("checkbox", { checked: true }).first().click();
    await expect(panel.getByText(`${unticked + 1} left unticked`, { exact: true })).toBeVisible();
    await expect(
      panel.getByRole("button", { name: `Apply ${applyCount - 1} change${applyCount === 2 ? "" : "s"}` })
    ).toBeVisible();
  });

  test(`the applied line dates the change as day and short month (${look} look)${look === "old" ? " @old-look" : ""}`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the desktop run covers the date");
    const { email, site } = siteFor(testInfo, `cms-date-${look}`);
    await signIn(page, request, email);
    const id = await seedWordPressReport(request, email, site);
    await fakeWordPressApproval(page, site);

    const panel = await openApplyFixes(page, id, look);
    await panel.getByRole("button", { name: "Connect WordPress" }).click();
    await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
    await panel.getByRole("button", { name: /^Apply \d+ change/ }).click();
    const line = panel.locator(".cms-application > p").first();
    await expect(line).toContainText(/^Applied/);
    const now = new Date();
    const today = `${now.getUTCDate()} ${MONTHS[now.getUTCMonth()]}`;
    await expect(line).toHaveText(new RegExp(`in WordPress, ${today}$`));
    await expect(line).not.toContainText(/\d{1,2}\/\d{1,2}\/\d{4}|AM|PM/);
  });

  test(`a re-audit that didn't finish says why and offers to run the check again (${look} look)${look === "old" ? " @old-look" : ""}`, async ({
    page,
    request
  }, testInfo) => {
    const { email, site } = siteFor(testInfo, `cms-rerun-${look}`);
    await signIn(page, request, email);
    const id = await seedWordPressReport(request, email, site);
    await page.route(`**/api/reports/${id}/cms-fixes`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      body.applications = [
        {
          id: "app-e2e-failed-rerun",
          status: "applied",
          provider: "wordpress",
          createdAt: new Date().toISOString(),
          changes: [{ pageUrl: `${site}/`, key: "description", issueIds: [] }],
          verify: { ok: true, results: [{ ok: true }] },
          rerun: { status: "failed", reportId: "", issues: [] }
        }
      ];
      return route.fulfill({ response, json: body });
    });
    let auditUrl = "";
    await page.route("**/api/audit", (route) => {
      auditUrl = route.request().postDataJSON()?.url || "";
      return route.fulfill({ json: { ok: true, reportPath: `/beta/reports/${id}` } });
    });

    const panel = await openApplyFixes(page, id, look);
    await expect(panel.getByText("The re-audit didn’t finish, so it can’t confirm these fixes yet.")).toBeVisible();
    await expect(panel.getByText(/Re-audit: failed/)).toHaveCount(0);
    await panel.getByRole("button", { name: "Run the check again" }).click();
    await expect.poll(() => auditUrl).toBe(`${site}/`);
  });
}

test("a value the CMS stored differently from the preview is shown with what was stored", async ({
  page,
  request
}, testInfo) => {
  const { email, site } = siteFor(testInfo, "cms-stored");
  await signIn(page, request, email);
  const id = await seedWordPressReport(request, email, site);
  await page.route(`**/api/reports/${id}/cms-fixes`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    body.applications = [
      {
        id: "app-e2e-stored",
        status: "applied",
        provider: "wordpress",
        createdAt: new Date().toISOString(),
        changes: [
          { pageUrl: `${site}/`, key: "title", label: "title", after: "Boots & shoes", requested: "Boots and shoes" },
          { pageUrl: `${site}/`, key: "description", label: "meta description", after: "Kept as previewed" }
        ]
      }
    ];
    return route.fulfill({ response, json: body });
  });

  const panel = await openApplyFixes(page, id, "new");
  await expect(panel.getByText("Your CMS saved these differently from the preview:")).toBeVisible();
  await expect(panel.locator(".cms-application li")).toHaveText([`title on ${site}/: Boots & shoes`]);
});

test("undo asks first when our change would stay on the live page", async ({ page, request }, testInfo) => {
  const { email, site } = siteFor(testInfo, "cms-undo-limit");
  await signIn(page, request, email);
  const id = await seedWordPressReport(request, email, site);
  let undone = false;
  await page.route(`**/api/reports/${id}/cms-fixes`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    body.applications = [
      {
        id: "app-e2e-limit",
        status: "applied",
        provider: "wordpress",
        createdAt: new Date().toISOString(),
        changes: [{ pageUrl: `${site}/`, key: "title", label: "title", after: "New title" }]
      }
    ];
    return route.fulfill({ response, json: body });
  });
  await page.route(`**/api/reports/${id}/cms-fixes/app-e2e-limit/rollback**`, (route) => {
    if (!new URL(route.request().url()).searchParams.has("check")) {
      undone = true;
      return route.fulfill({ json: { ok: false } });
    }
    return route.fulfill({
      json: { ok: true, limits: [{ pageUrl: `${site}/`, reason: "A newer draft is waiting. Publish it to finish." }] }
    });
  });

  const panel = await openApplyFixes(page, id, "new");
  await panel.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("A newer draft is waiting. Publish it to finish.");
  expect(undone).toBe(false);
  await panel.getByRole("button", { name: "Keep the changes" }).click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await panel.getByRole("button", { name: "Undo", exact: true }).click();
  await panel.getByRole("button", { name: "Undo what can be undone" }).click();
  await expect.poll(() => undone).toBe(true);
});

test("a site known to run another CMS shows that CMS first and folds the rest, WordPress included", async ({
  page,
  request
}, testInfo) => {
  const { email, site } = siteFor(testInfo, "cms-ghost");
  await signIn(page, request, email);
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        reportUrl: `${site}/`,
        pages: [{ url: `${site}/`, static: { generator: "Ghost 5.80" } }]
      }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  const panel = await openApplyFixes(page, id, "new");
  await expect(panel.getByText("This site runs on Ghost.")).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Ghost" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Connect WordPress" })).toBeHidden();
  await expect(panel.locator("details.cms-other-cms")).not.toHaveAttribute("open", "");
  await panel.locator("details.cms-other-cms").getByText("Other CMS", { exact: true }).click();
  await expect(panel.getByRole("button", { name: "Connect WordPress" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Ghost" })).toHaveCount(1);
});
