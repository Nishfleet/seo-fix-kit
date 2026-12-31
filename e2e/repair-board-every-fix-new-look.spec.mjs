import { expect, test } from "./fixtures.mjs";
import { shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";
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

test("Select all on the Repair board offers every matching fix beyond the drawn rows, and a bulk action reaches them all", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-select-every");
  await reportMenu(page, "Repair board");
  const rows = board(page).locator(".issue-board-row");
  const selectAll = board(page).locator(".issue-board-select-all");
  await board(page).getByRole("button", { name: "Show 12 more" }).click();
  await expect(rows).toHaveCount(24);

  await selectAll.getByRole("checkbox").check();
  await expect(selectAll.locator("label"), "the count names what is ticked, not a total").toHaveText("24 selected");
  const every = selectAll.getByRole("button", { name: "Select all 100" });
  await every.click();
  await expect(selectAll.locator("label")).toHaveText("All 100 selected");
  await expect(every).toHaveCount(0);
  const bar = page.getByRole("toolbar", { name: "100 problems selected" });
  await expect(bar).toBeVisible();

  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").selectOption("in_progress");
  await expect(page.getByText("Updated 100 problems.")).toBeVisible();
  await expect(bar).toBeHidden();
  for (let shown = 24; shown < 100; shown += 12)
    await board(page)
      .getByRole("button", { name: /^Show \d+ more$/ })
      .click();
  await expect(
    rows.last().locator(".issue-board-meta .status-pill"),
    "a fix that was never drawn changed too"
  ).toHaveText(/in progress/i);

  await selectAll.getByRole("checkbox").check();
  await expect(selectAll.locator("label")).toHaveText("All 100 selected");
  await board(page).getByRole("combobox", { name: "View" }).selectOption("all");
  await expect(selectAll.locator("label"), "a new filter starts with nothing selected").toHaveText("Select all");
  await expect(page.getByRole("toolbar", { name: /selected$/ })).toHaveCount(0);
});

test("Clear selection after Select all on the Repair board unticks every fix", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "board-clear-every");
  await reportMenu(page, "Repair board");
  const selectAll = board(page).locator(".issue-board-select-all");
  await selectAll.getByRole("checkbox").check();
  await expect(selectAll.locator("label")).toHaveText("12 selected");
  await selectAll.getByRole("button", { name: "Select all 100" }).click();
  await selectAll.getByRole("button", { name: "Clear selection" }).click();
  await expect(selectAll.locator("label")).toHaveText("Select all");
  await expect(selectAll.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByRole("toolbar", { name: /selected$/ })).toHaveCount(0);
});

test("the Repair board says how many fixes are drawn beside Show more, and announces the count when more arrive", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-footer-count");
  await reportMenu(page, "Repair board");
  const footer = board(page).locator(".issue-board-show-more");
  const top = board(page).locator(".team-board-count");
  const more = footer.getByRole("button", { name: "Show 12 more" });
  await expect(footer.locator("p")).toHaveText("Showing 1–12 of 100 page fixes");
  await expect(top).toHaveAttribute("aria-live", "polite");
  const [countBox, buttonBox] = await Promise.all([footer.locator("p").boundingBox(), more.boundingBox()]);
  expect(
    Math.abs(countBox.y + countBox.height / 2 - (buttonBox.y + buttonBox.height / 2)),
    "the count sits on the button's row"
  ).toBeLessThan(4);

  await more.click();
  await expect(footer.locator("p")).toHaveText("Showing 1–24 of 100 page fixes");
  await expect(top, "the count above says the same").toHaveText("Showing 1–24 of 100 page fixes");
});

test("the Repair board's sections keep one rhythm, its cards for other ways to ship a tighter one, and all its prose keeps one reading measure", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "board-rhythm");
  const id = await seedPaidBusyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.locator("#report-panel-repair");
  await expect(panel.getByRole("region", { name: "Get the fixes as a pull request" })).toBeVisible();
  await expect(panel.locator(".remediation-brief-panel")).toBeVisible();
  const { gaps, cardGaps, wide } = await panel.evaluate((element) => {
    const sections = [...element.children].filter((child) => child.getBoundingClientRect().height > 0);
    const card = (/** @type {Element} */ section) =>
      section.matches(".fix-kit-code-hosts, .assistant-panel, .remediation-brief-panel");
    const gap = (/** @type {number} */ index) =>
      Math.round(sections[index + 1].getBoundingClientRect().top - sections[index].getBoundingClientRect().bottom);
    const probe = document.createElement("span");
    probe.textContent = "0".repeat(65);
    return {
      gaps: sections.slice(1).flatMap((section, index) => (card(section) && card(sections[index]) ? [] : [gap(index)])),
      cardGaps: sections
        .slice(1)
        .flatMap((section, index) => (card(section) && card(sections[index]) ? [gap(index)] : [])),
      wide: [...element.querySelectorAll("p")]
        .filter((paragraph) => paragraph.checkVisibility() && paragraph.textContent.trim())
        .filter((paragraph) => {
          paragraph.append(probe);
          const measure = probe.getBoundingClientRect().width;
          probe.remove();
          return paragraph.getBoundingClientRect().width > Math.ceil(measure) + 1;
        })
        .map((paragraph) => paragraph.textContent.slice(0, 40))
    };
  });
  expect(gaps.length + cardGaps.length, "the board has several sections").toBeGreaterThan(3);
  expect(new Set(gaps).size, `every gap between sections is the same: ${gaps.join(", ")}`).toBe(1);
  expect(cardGaps.length, "the other ways to ship sit together as cards").toBeGreaterThan(0);
  expect(new Set(cardGaps).size, `every gap between those cards is the same: ${cardGaps.join(", ")}`).toBe(1);
  expect(cardGaps[0], "the cards sit closer together than the sections").toBeLessThan(gaps[0]);
  expect(wide, "no paragraph runs past about 65 characters").toEqual([]);
});

test("the Repair board's filters hold still while the queue loads", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "board-filters-still");
  await reportMenu(page, "Repair board");
  await watchLayoutShifts(page);
  await page.reload();
  await expect(board(page).locator(".issue-board-row").first()).toBeVisible();
  await expect(
    board(page)
      .getByRole("group", { name: "Export repair board" })
      .or(board(page).locator("summary.table-export-summary"))
  ).toBeVisible();
  expect(await shiftSinceStart(page)).toBe(0);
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

test("the rows drawn by Show more stay drawn after a reload, and a new filter starts at 12 again", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-show-more-reload");
  await reportMenu(page, "Repair board");
  const rows = board(page).locator(".issue-board-row");
  const more = board(page).getByRole("button", { name: "Show 12 more" });
  await more.click();
  await expect(rows).toHaveCount(24);
  await more.click();
  await expect(rows).toHaveCount(36);

  await page.reload();
  await expect(board(page).locator(".team-board-count")).toHaveText("Showing 1–36 of 100 page fixes");
  await expect(rows).toHaveCount(36);

  await board(page).getByRole("combobox", { name: "View" }).selectOption("all");
  await expect(rows).toHaveCount(12);
  await board(page).getByRole("combobox", { name: "View" }).selectOption("active");
  await expect(rows).toHaveCount(12);
});
