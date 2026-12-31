import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { reportMenu } from "./support/report-session.mjs";

test("problem filters live in the URL, survive a reload and save as a named view @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "views");
  await signIn(page, request, email);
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

test("the Lens-ready filter shows only the image problems that keep a site out of image search @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "lens");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-filter > summary").click();
  const area = page.getByRole("combobox", { name: "Area" });
  const lens = area.locator("option", { hasText: "Lens-ready images" });
  await expect(lens).toHaveCount(1);
  await area.selectOption({ label: (await lens.textContent()).trim() });
  await expect(page).toHaveURL(/[?&]category=lens/);
  await expect(page.getByText("Images missing alt attributes").first()).toBeVisible();
  await expect(page.getByText(/missing a title tag|title tag is missing/i)).toHaveCount(0);
});

test("saving and deleting a view by keyboard leaves focus on the saved views controls", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "views-focus");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}?look=new&board=all`);
  await reportMenu(page, "Repair board");
  const save = page.getByRole("button", { name: "Save view" });
  await save.focus();
  await page.keyboard.press("Enter");
  await page.getByPlaceholder("Name this view").fill("Every fix");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Saved views")).toBeFocused();

  await page.getByRole("button", { name: "Delete view" }).focus();
  await page.keyboard.press("Enter");
  await expect(save).toBeFocused();
});
