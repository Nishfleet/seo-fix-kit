import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("problem filters live in the URL, survive a reload and save as a named view", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "views");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-filter > summary").click();
  const search = page.getByPlaceholder("Search problems, pages or fixes");
  await search.fill("title");
  await page.getByRole("combobox", { name: "Severity" }).selectOption("critical");
  await expect(page).toHaveURL(/[?&]q=title/);
  await expect(page).toHaveURL(/[?&]severity=critical/);

  await page.reload();
  await page.locator(".report-filter > summary").click();
  await expect(page.getByPlaceholder("Search problems, pages or fixes")).toHaveValue("title");
  await expect(page.getByRole("combobox", { name: "Severity" })).toHaveValue("critical");

  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByPlaceholder("Name this view").fill("Critical titles");
  await page.getByLabel("Share with the team").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete view" })).toBeVisible();

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.locator(".report-filter > summary").click();
  await expect(page).not.toHaveURL(/severity=/);
  await page.getByLabel("Saved views").selectOption({ label: "Critical titles" });
  await expect(page).toHaveURL(/[?&]severity=critical/);
  await expect(page.getByPlaceholder("Search problems, pages or fixes")).toHaveValue("title");
});
