import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("a client's work log keeps each time on one line and shows its whole note hint", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "work-log");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, reportUrl: "https://steady.example/" }
  });
  await page.goto("/beta/agency?look=new");
  await page.getByRole("button", { name: /steady\.example/ }).click();
  const panel = page.getByRole("dialog", { name: "steady.example" });
  await panel.locator("summary", { hasText: "Work log" }).click();
  const note = panel.getByRole("textbox", { name: "Add a note" });
  await note.fill("Sent the monthly report");
  await panel.getByRole("button", { name: "Add note" }).click();
  const times = panel.getByRole("list", { name: "Work log" }).locator("time");
  await expect(times.first()).toBeVisible();
  const lines = () =>
    times.evaluateAll((nodes) =>
      nodes.map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length;
      })
    );
  await expect.poll(async () => [...new Set(await lines())]).toEqual([1]);
  const fits = await note.evaluate((input) => {
    const style = getComputedStyle(input);
    const pen = document.createElement("canvas").getContext("2d");
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return { text: pen.measureText(input.placeholder).width, room };
  });
  expect(fits.text).toBeLessThanOrEqual(fits.room);
});
