import { expect, test } from "./fixtures.mjs";
import { seed, signIn, reportMenu } from "./support/report-session.mjs";

test.skip(({ isMobile }) => !isMobile, "the sheet is the phone's layout of the bulk bar");

test("the open phone bulk sheet keeps Clear beside the count and gives Assign and Status a row they can be read in", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "bulk-sheet-rows");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const picks = page.getByRole("checkbox", { name: /^Select (?!all)/ });
  for (const at of [0, 1, 2]) await picks.nth(at).check();
  const bar = page.getByRole("toolbar", { name: "3 problems selected" });
  await bar.getByRole("button", { name: "Actions" }).click();
  const top = async (/** @type {import("@playwright/test").Locator} */ locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error("not drawn");
    return { middle: box.y + box.height / 2, width: box.width };
  };
  const toggle = await top(bar.getByRole("button", { name: "Hide actions" }));
  const clear = await top(bar.getByRole("button", { name: "Clear", exact: true }));
  const assign = await top(bar.getByRole("combobox", { name: "Assign" }));
  const status = await top(bar.getByRole("combobox", { name: "Status" }));
  expect(Math.abs(clear.middle - toggle.middle), "Clear is not left alone on a row").toBeLessThan(4);
  expect(Math.abs(assign.middle - status.middle), "the two pickers share a row").toBeLessThan(4);
  expect(assign.width, "wide enough to read Assign 3 to…").toBeGreaterThanOrEqual(140);
});
