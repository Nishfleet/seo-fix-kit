import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const board = (page) => page.locator(".team-repair-panel");

/** @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 */
async function seedPaidBusyReport(request, email) {
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return id;
}

test("the Repair board shows 12 more fixes at a time until every fix is reachable, with focus on the first new row", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-show-more");
  await reportMenu(page, "Repair board");
  const rows = board(page).locator(".issue-board-row");
  const count = board(page).locator(".team-board-count");
  const more = board(page).getByRole("button", { name: /^Show \d+ more$/ });
  await expect(count).toHaveText("Showing 1–12 of 100 page fixes");
  await expect(rows).toHaveCount(12);
  await expect(more).toHaveText("Show 12 more");

  await more.click();
  await expect(rows).toHaveCount(24);
  await expect(count).toHaveText("Showing 1–24 of 100 page fixes");
  await expect(rows.nth(12).locator("summary"), "focus moves to the first row that just arrived").toBeFocused();

  for (let shown = 24; shown < 96; shown += 12) await more.click();
  await expect(rows).toHaveCount(96);
  await expect(more).toHaveText("Show 4 more");
  await more.click();
  await expect(rows).toHaveCount(100);
  await expect(rows.nth(96).locator("summary")).toBeFocused();
  await expect(count).toHaveText("100 page fixes");
  await expect(more).toHaveCount(0);

  await board(page).getByRole("combobox", { name: "View" }).selectOption("all");
  await expect(rows, "a new filter starts the list over at its first 12 rows").toHaveCount(12);
  await expect(more).toBeVisible();
});

test("Esc in the Repair board's Invite form closes it and returns focus to Invite", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-invite-esc");
  await reportMenu(page, "Repair board");
  const card = board(page).locator(".team-member-card");
  const invite = card.getByRole("button", { name: "Invite", exact: true });
  await invite.click();
  const email = card.getByLabel("Email");
  await expect(email).toBeFocused();
  await email.fill("someone@example.com");
  await card.getByLabel("Name").focus();
  await page.keyboard.press("Escape");
  await expect(email).toHaveCount(0);
  await expect(invite).toBeFocused();
});

test("the pull request section offers Connect GitHub and Connect GitLab as matching buttons, in a readable measure", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "board-code-hosts");
  const id = await seedPaidBusyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  const github = section.getByRole("button", { name: "Connect GitHub", exact: true });
  const gitlab = section.getByRole("button", { name: "Connect GitLab", exact: true });
  await expect(github).toBeVisible();
  await expect(gitlab).toBeVisible();
  const look = (button) =>
    button.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        height: element.getBoundingClientRect().height,
        fill: style.backgroundColor,
        border: style.borderTopWidth,
        weight: style.fontWeight
      };
    });
  expect(await look(gitlab), "both hosts offer the same kind of button").toEqual(await look(github));
  await expect(
    section.getByText(/Nothing changes on your site until you review and merge it/).locator("visible=true"),
    "the section says what the pull request does once"
  ).toHaveCount(1);
  for (const paragraph of await section.locator("p").locator("visible=true").all()) {
    const { width, ch } = await paragraph.evaluate((element) => {
      const probe = document.createElement("span");
      probe.textContent = "0".repeat(65);
      element.append(probe);
      const measure = probe.getBoundingClientRect().width;
      probe.remove();
      return { width: element.getBoundingClientRect().width, ch: measure };
    });
    expect(width, "text in the section stays within about 65 characters").toBeLessThanOrEqual(Math.ceil(ch) + 1);
  }

  await gitlab.click();
  await expect(gitlab).toHaveAttribute("aria-expanded", "true");
  await section.getByLabel("GitLab project (group/project)").fill("acme/widgets-site");
  await section.getByLabel("Access token").fill("glpat-e2e-token");
  await section.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(section.getByRole("button", { name: "Open a GitLab merge request" })).toBeVisible();
  await expect(section.getByText("acme/widgets-site", { exact: true })).toBeVisible();
});

test("the report assistant's voice control is quieter than Ask", async ({ page, request }, testInfo) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {}
      stop() {}
      abort() {}
    };
  });
  const email = await signIn(page, request, testInfo, "assistant-voice-quiet");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Questions about your audit, answered from its findings" });
  const voice = panel.getByRole("button", { name: "Ask by voice" });
  await expect(voice).toBeVisible();
  const look = await voice.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fill: style.backgroundColor, border: style.borderTopWidth };
  });
  expect(look, "voice is a quiet text control, not a framed button").toEqual({
    fill: "rgba(0, 0, 0, 0)",
    border: "0px"
  });
});

test("the Repair board's Export is as tall as the filter selects beside it", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "board-export-height");
  await reportMenu(page, "Repair board");
  const toolbar = board(page).locator(".repair-filters");
  const height = (locator) => locator.evaluate((element) => element.getBoundingClientRect().height);
  const exportButton = toolbar.locator("summary.table-export-summary");
  await expect(exportButton).toBeVisible();
  expect(await height(exportButton)).toBe(await height(toolbar.getByLabel("View")));
});
