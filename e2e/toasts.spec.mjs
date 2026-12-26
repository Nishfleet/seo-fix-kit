import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("adding and removing a teammate each confirm with a short notice that goes away", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "toast-team");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/settings/team?look=new");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const mate = uniqueEmail(testInfo, "toast-mate");
  await page.locator("#settings-team-email").fill(mate);
  await page.getByRole("button", { name: "Send invite" }).click();
  /** On a phone the notice lands under the pointer that just pressed, and a hovered notice stays. */
  await page.mouse.move(0, 0);
  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(notices.getByText("Invite sent.")).toBeVisible();
  await page.clock.runFor(6000);
  await expect(notices.getByText("Invite sent.")).toHaveCount(0);

  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Confirm remove", exact: true });
  await expect(confirm).toHaveAccessibleDescription(`Removes ${mate} from the workspace`);
  await confirm.click();
  await expect(notices.getByText("Teammate removed.")).toBeVisible();
});

test("deleting a saved view can be undone from the notice @old-look", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "toast-view");
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?severity=critical`);
  await page.locator(".report-filter > summary").click();
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByPlaceholder("Name this view").fill("Critical only");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(notices.getByText("Saved view “Critical only”")).toBeVisible();
  await page.getByRole("button", { name: "Delete view" }).click();
  await expect(notices.getByText("Deleted view “Critical only”")).toBeVisible();
  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(notices.getByText("Deleted view “Critical only”")).toHaveCount(0);
  const menu = page.locator(".report-filter");
  if (!(await menu.evaluate((element) => element.hasAttribute("open")))) await menu.locator("> summary").click();
  await expect(page.getByRole("button", { name: "Delete view" })).toBeVisible();
});

test("the first audit takes a bare domain without the browser's URL warning", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "toast-bare");
  let posted = "";
  await page.route("**/api/audit", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posted = route.request().postDataJSON()?.url || "";
    return route.fulfill({ json: { ok: false, error: "stop here" }, status: 200 });
  });
  await page.goto("/beta?look=new#new-audit");
  await page.locator("#audit-url").fill("fernway.example");
  await page.getByRole("button", { name: "Run an audit" }).click();
  await expect.poll(() => posted).toBe("fernway.example");
});
