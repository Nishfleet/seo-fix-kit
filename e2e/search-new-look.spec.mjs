import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("in the new look search opens with starting points and offers an audit of a typed domain", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "search-look");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 64, daysAgo: 1, reportUrl: "https://fernway.example/" }
  });

  await page.goto("/beta/reports?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const list = page.getByRole("listbox");
  await expect(list.getByRole("group", { name: "Actions" }).getByRole("option", { name: /New audit/ })).toBeVisible();
  await expect(list.getByRole("group", { name: "Reports" })).toContainText("fernway.example");

  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("fernway");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/beta\/reports\/[^/?]+/);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(list.getByRole("group", { name: "Recent" })).toContainText("fernway.example");
  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("zzzz");
  await expect(page.getByText("No results for “zzzz”.")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("newclient.example");
  await expect(page.getByRole("option", { name: /Run an audit of newclient\.example/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/beta#new-audit$/);
  await expect(page.locator("#audit-url")).toHaveValue("newclient.example");
});
