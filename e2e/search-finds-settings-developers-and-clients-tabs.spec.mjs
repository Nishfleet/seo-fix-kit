import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const INPUT = "Jump to a client, site, report or page";

for (const look of ["new", "old"]) {
  test(`in the ${look} look search opens Settings, Developers and Clients tabs by name`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `search-tabs-${look}`);
    await signIn(page, request, email, { look });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await page.goto(`/beta?look=${look}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const box = page.getByRole("combobox", { name: INPUT });
    const search = async (/** @type {string} */ words) => {
      if (isMobile)
        await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "Search" }).click();
      else await page.keyboard.press("ControlOrMeta+k");
      await box.fill(words);
      return page.getByRole("option").first();
    };
    const close = async () => {
      await page.keyboard.press("Escape");
      await expect(box).toHaveCount(0);
    };

    const finds = [
      ["team", "Team"],
      ["invite", "Team"],
      ["notifications", "Notifications"],
      ["privacy", "Privacy and data"],
      ["passkey", "Security"],
      ["integrations", "Integrations"],
      ["audit widget", "Audit widget"],
      ["lead widget", "Lead widget"],
      ["proposal", "Proposals"],
      ["prospects", "Prospects"],
      ["dark mode", look === "new" ? "General" : "Appearance and language"]
    ];
    for (const [words, name] of finds) {
      await expect(await search(words), words).toContainText(name);
      await close();
    }

    for (const [words, url, tab] of [
      ["invite", /\/beta\/settings\/team/, /^Team/],
      ["audit widget", /\/beta\/developers\/widget/, /^Audit widget/],
      ["prospects", /\/beta\/agency\?(.*&)?tab=prospects/, /^Prospects/]
    ]) {
      await (await search(/** @type {string} */ (words))).click();
      await expect(page).toHaveURL(/** @type {RegExp} */ (url));
      await expect(page.getByRole("tab", { name: /** @type {RegExp} */ (tab) })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    }
  });
}

test("search leaves out the Clients tabs for an account whose Clients page has none", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the jump menu opens from a keyboard here");
  await signIn(page, request, uniqueEmail(testInfo, "search-no-agency"), { look: "new" });
  const clients = page.waitForResponse(/\/api\/agency\/clients/);
  await page.goto("/beta/agency?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await clients;
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  const box = page.getByRole("combobox", { name: INPUT });
  await box.fill("invite");
  await expect(page.getByRole("option").first()).toContainText("Team");
  for (const words of ["prospects", "proposal", "lead widget"]) {
    await box.fill(words);
    await expect(page.getByRole("option")).toHaveCount(0);
  }
});
