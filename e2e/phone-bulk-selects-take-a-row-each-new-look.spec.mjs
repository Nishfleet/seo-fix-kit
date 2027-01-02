import { expect, test } from "./fixtures.mjs";
import { seed, signIn, reportMenu } from "./support/report-session.mjs";

test.skip(({ isMobile }) => !isMobile, "the sheet is the phone's layout of the bulk bar");

test("at 320px each picker in the open bulk sheet takes a row and shows its words whole", async ({
  page,
  request
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const email = await signIn(page, request, testInfo, "bulk-sheet-320");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const picks = page.getByRole("checkbox", { name: /^Select (?!all)/ });
  for (const at of [0, 1, 2]) await picks.nth(at).check();
  const bar = page.getByRole("toolbar", { name: "3 problems selected" });
  await bar.getByRole("button", { name: "Actions" }).click();
  const assign = bar.getByRole("combobox", { name: "Assign" });
  const status = bar.getByRole("combobox", { name: "Status" });
  const [first, second] = await Promise.all([assign.boundingBox(), status.boundingBox()]);
  expect(second?.y, "Status sits under Assign").toBeGreaterThanOrEqual((first?.y || 0) + (first?.height || 0));
  for (const picker of [assign, status]) {
    const spare = await picker.evaluate((select) => {
      const chosen = /** @type {HTMLSelectElement} */ (select);
      const fitted = chosen.cloneNode(false);
      fitted.append(chosen.options[chosen.selectedIndex].cloneNode(true));
      /** @type {HTMLElement} */ (fitted).style.width = "max-content";
      chosen.after(fitted);
      const need = /** @type {HTMLElement} */ (fitted).getBoundingClientRect().width;
      fitted.remove();
      return chosen.getBoundingClientRect().width - need;
    });
    expect(spare, "room for the words").toBeGreaterThanOrEqual(0);
  }
});
