import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function seed(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

test("the Repair board shows each fix once and starts with one page of every problem in To fix order", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "board-once");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-row").first()).toBeVisible();
  const toFix = await page
    .locator(".rnl-row .rnl-row-title")
    .evaluateAll((titles) => titles.map((title) => title.firstChild?.textContent?.trim() || ""));
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
  const rows = page.locator(".team-repair-panel .issue-board-title");
  await expect(rows.first()).toBeVisible();
  await expect(page.locator(".team-board-count")).toHaveText(
    /^Showing 12 of 100 page fixes from the [\d,]+ in this report\. Export has all 100\.$/
  );
  const shown = await rows.evaluateAll((items) =>
    items.map((item) => `${item.querySelector("h3").textContent}|${item.querySelector("small").textContent}`)
  );
  expect(shown).toHaveLength(12);
  expect(new Set(shown).size).toBe(12);
  expect(shown.every((row) => !/ on \//.test(row.split("|")[0]))).toBe(true);
  const titles = shown.map((row) => row.split("|")[0]);
  expect(titles.slice(0, toFix.length)).toEqual(toFix);
  expect(titles).toContain("Hero image is lazy-loaded, so it paints late");
});
