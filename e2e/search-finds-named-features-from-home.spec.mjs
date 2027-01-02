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
  test(`in the ${look} look search from Home finds report features and help by name`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `search-features-${look}`);
    await signIn(page, request, email, { look });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } });
    await page.goto(`/beta?look=${look}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const { box, search } = searchBox(page, isMobile);

    for (const [words, name] of [
      ["repair", "Repair board"],
      ["repair board", "Repair board"],
      ["insights", "Insights"],
      ["pdf", "Report actions"],
      ["download fix files", "Report actions"],
      ["gitlab", "Integrations"],
      ["score history", "History"],
      ["autopilot", "Repair board"],
      ["2fa", "Security"],
      ["two factor", "Security"],
      ["contact support", "Contact support"]
    ])
      await expect((await search(words)).filter({ hasText: name }).first(), words).toBeVisible();

    await (await search("repair board")).filter({ hasText: "Repair board" }).first().click();
    await expect(box).toHaveCount(0);
    await expect(page).toHaveURL(/\/beta\/reports\/[^/?#]+#repair$/);
    await expect(
      page.getByRole("heading", { name: look === "new" ? "Repair board" : "Assign, draft and track each fix" })
    ).toBeVisible({ timeout: 25_000 });
  });
}

test("search opens Reports on Fix packs and asks which of two sites to connect", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "search-picks-a-site");
  await signIn(page, request, email, { look: "new" });
  for (const host of ["fernway.example", "orbit.example"])
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const { search } = searchBox(page, isMobile);

  const options = await search("site connections");
  await expect(options).toHaveCount(2);
  await expect(options.filter({ hasText: "orbit.example" })).toHaveCount(1);
  await options.filter({ hasText: "orbit.example" }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/orbit\.example#connections$/);

  await (await search("fix packs")).first().click();
  await expect(page).toHaveURL(/\/beta\/reports\?tab=fixpacks$/);
});
