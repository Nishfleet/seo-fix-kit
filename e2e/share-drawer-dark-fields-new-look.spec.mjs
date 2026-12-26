import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/** @param {string} css an rgb() colour @returns {number} its relative luminance */
const luminance = (css) => {
  const [r, g, b] = css
    .match(/\d+/g)
    .slice(0, 3)
    .map((part) => Number(part) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** @param {import("@playwright/test").Locator} control @returns {Promise<number>} text against its own background */
const contrast = async (control) => {
  const [ink, paper] = await control.evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.color, style.backgroundColor];
  });
  const [low, high] = [luminance(ink), luminance(paper)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};

test("in dark mode the Proposal drawer's fields and buttons can be read", async ({ page, request }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  const email = await signIn(page, request, testInfo, "dark-proposal");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: /^Proposal/ }).click();
  const drawer = page.locator("dialog[open]");
  await expect(drawer.locator("#proposal-name")).toBeVisible();
  expect(await contrast(drawer.locator("#proposal-name")), "Title").toBeGreaterThanOrEqual(4.5);
  expect(await contrast(drawer.locator("#proposal-client")), "Client").toBeGreaterThanOrEqual(4.5);
  expect(await contrast(drawer.getByRole("button", { name: "Create proposal" })), "Create").toBeGreaterThanOrEqual(3);
});
