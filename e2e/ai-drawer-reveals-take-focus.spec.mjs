import { expect, test } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";

test("what an AI drawer button reveals takes focus from it", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-reveal");

  for (const [view, button, revealed] of [
    ["competitors", "Compare with Google rank by topic", "Google rank and AI answers, by topic"],
    ["sources", "Do other sites back up what you say?", "Do other sites back up what you say?"],
    ["settings", "Suggest questions", "Suggested questions"]
  ]) {
    await page.goto(`/beta/ai-visibility?look=new&view=${view}`);
    await page.getByRole("dialog").getByRole("button", { name: button }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").getByRole("group", { name: revealed })).toBeFocused();
  }

  await page.getByRole("dialog").getByRole("button", { name: "Find questions in call notes" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Paste sales-call notes, support tickets or reviews")).toBeFocused();
});

test("switching an AI drawer to the other insights moves focus to its title", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-reveal-demand");
  await openView(page, "Competitors");
  await page.goto("/beta/ai-visibility?look=new&view=demand");
  const other = page.getByRole("button", { name: "See the other insights" });
  await other.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Insights", exact: true })).toBeFocused();
});
