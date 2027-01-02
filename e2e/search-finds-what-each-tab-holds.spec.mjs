import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const INPUT = "Jump to a client, site, report or page";

/** @param {import("@playwright/test").Page} page @param {boolean} isMobile */
function searchBox(page, isMobile) {
  const box = page.getByRole("combobox", { name: INPUT });
  return {
    box,
    async search(/** @type {string} */ words) {
      if (!(await box.count())) {
        if (isMobile)
          await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "Search" }).click();
        else await page.keyboard.press("ControlOrMeta+k");
      }
      await box.fill(words);
      return page.getByRole("listbox").getByRole("option");
    }
  };
}

for (const look of ["new", "old"]) {
  test(`in the ${look} look search finds the names each tab holds and adds a site or a client`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `search-holds-${look}`);
    await signIn(page, request, email, { look });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } });
    const clients = page.waitForResponse(/\/api\/agency\/clients/);
    await page.goto(`/beta?look=${look}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const { box, search } = searchBox(page, isMobile);
    await search("");
    await clients;

    const general = look === "new" ? "General" : "Appearance and language";
    for (const [words, name] of [
      ["search console", "Integrations"],
      ["google search console", "Integrations"],
      ["analytics", "Integrations"],
      ["bing", "Integrations"],
      ["clarity", "Site connections"],
      ["server logs", "Site connections"],
      ["branding", "Report branding"],
      ["white label", "Report branding"],
      ["timezone", general],
      ["time zone", general],
      ["recovery contact", "Security"],
      ["allowed networks", "Security"],
      ["referral", "Billing"],
      ["payment history", "Billing"],
      ["lost links", "Notifications"],
      ["download my data", "Privacy and data"],
      ["sender name", "Client emails"],
      ["csv", "Prospects"],
      ["quick start", "Docs"],
      ["add a site", "Add a site"],
      ["add a client", "Add a client"],
      ["sign out", "Sign out"],
      ["log out", "Sign out"]
    ]) {
      await expect((await search(words)).filter({ hasText: name }).first(), words).toBeVisible();
    }
    for (const words of ["add a site", "add a client", "sign out", "log out"])
      await expect((await search(words)).first(), words).toContainText(/Add a (site|client)|Sign out/);
    await expect((await search("sign")).filter({ hasText: "Sign out" })).toHaveCount(0);

    await (await search("add a site")).first().click();
    await expect(box).toHaveCount(0);
    await expect(page.getByLabel("Domain", { exact: true })).toBeFocused();
    await expect(page).toHaveURL(/\/beta\/sites$/);

    await (await search("add a client")).first().click();
    await expect(page.getByRole("dialog", { name: "Add a client" })).toBeVisible();
    await expect(page).toHaveURL(/\/beta\/agency$/);
    await page.keyboard.press("Escape");

    await (await search("white label")).filter({ hasText: "Report branding" }).click();
    await expect(page).toHaveURL(/\/beta\/reports\/[^/?]+.*#share$/);
    await expect(page.getByLabel("Agency name").first()).toBeVisible({ timeout: 25_000 });
  });

  test(`in the ${look} look signing out from search signs the account out`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    await signIn(page, request, uniqueEmail(testInfo, `search-sign-out-${look}`), { look });
    await page.goto(`/beta?look=${look}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const { search } = searchBox(page, isMobile);
    const options = await search("log out");
    await expect(options.first()).toContainText("Sign out");
    const loggedOut = page.waitForResponse(/\/api\/beta\/logout/);
    await page.keyboard.press("Enter");
    expect((await loggedOut).ok()).toBe(true);
    await expect(page.getByLabel(/email/i).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole("navigation", { name: "App", exact: true })).toHaveCount(0);
  });
}

test("search offers no client actions or report branding without the Agency Workspace", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "search-no-agency-actions");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  const clients = page.waitForResponse(/\/api\/agency\/clients/);
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const { search } = searchBox(page, isMobile);
  await search("");
  await clients;
  for (const words of ["add a client", "sender name", "report branding"])
    await expect(await search(words), words).toHaveCount(0);
  await expect((await search("white label")).first()).toContainText("Billing");
});
