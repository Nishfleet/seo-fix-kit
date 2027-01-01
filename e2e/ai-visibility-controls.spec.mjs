import { dayLabel, expect, test } from "./fixtures.mjs";
import { trackedSite, openView, unnamedSite, phoneWidths, atWidth } from "./support/ai-visibility-site.mjs";
import { settle } from "./layout-shift.mjs";

test("AI visibility: pills are neutral and the intent filter wraps", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-pills");
  const answers = await openView(page, "Every answer");
  const pill = answers.locator(".aiv-prompt-tags .app-badge", { hasText: /branded/i }).first();
  await expect(pill).toBeVisible();
  await expect(pill).toHaveClass(/neutral/);
  await page.keyboard.press("Escape");
  const scores = await openView(page, "Scores and trend");
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect(intent).toBeVisible();
  const box = await scores.evaluate((element) => element.getBoundingClientRect().right);
  const cut = await intent
    .getByRole("button")
    .evaluateAll(
      (buttons, right) => buttons.filter((button) => button.getBoundingClientRect().right > right + 1).length,
      box
    );
  expect(cut).toBe(0);
  await page.keyboard.press("Escape");
  const changes = await openView(page, "Did a change move AI answers?");
  await expect(changes.getByRole("heading", { name: "Did a change move AI answers?", level: 3 })).toBeHidden();
});

test("AI visibility: the Scores intent filter shows every option in full", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-intent");
  const scores = await openView(page, "Scores and trend");
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect(intent.getByRole("button", { name: "Transactional" })).toBeVisible();
  for (const width of isMobile ? [412, 393, 390, 375, 360] : [null]) {
    await atWidth(page, width);
    const layout = await intent.evaluate((group) => {
      const edge = group.closest("dialog").getBoundingClientRect().right;
      const buttons = [...group.querySelectorAll("button")];
      const rows = new Map();
      for (const button of buttons) {
        const box = button.getBoundingClientRect();
        rows.set(Math.round(box.top), [...(rows.get(Math.round(box.top)) || []), Math.round(box.width)]);
      }
      const track = group.getBoundingClientRect();
      return {
        clipped: buttons.filter(
          (button) => button.scrollWidth > button.clientWidth + 1 || button.getBoundingClientRect().right > edge + 1
        ).length,
        overflow: group.scrollWidth > group.clientWidth + 1,
        rows: [...rows.values()],
        insets: [
          Math.round(buttons[0].getBoundingClientRect().left - track.left),
          Math.round(track.right - buttons.at(-1).getBoundingClientRect().right)
        ]
      };
    });
    expect(layout.insets[1], `the last option keeps the track's end inset at ${width}px`).toBe(layout.insets[0]);
    expect(layout.clipped).toBe(0);
    expect(layout.overflow).toBe(false);
    expect(layout.rows.map((row) => row.length)).toEqual([4]);
  }
});

test("AI visibility: settings copy names only the asked engines and the field rests on a hairline", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-settings");
  await page.getByRole("button", { name: "Add questions" }).click();
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  await expect(settings.getByText(/We ask ChatGPT and Perplexity/)).toBeVisible();
  await expect(settings).not.toContainText("Claude");
  const questions = settings.getByLabel(/Questions to ask/);
  await expect(questions).toBeFocused();
  const look = (field) =>
    field.evaluate((element) => {
      const css = getComputedStyle(element);
      return { outline: css.outlineStyle, border: css.borderTopColor, width: css.borderTopWidth };
    });
  const rest = await look(settings.getByLabel(/Competitors/));
  expect(await look(questions)).toEqual({ ...rest, outline: "none" });
  await questions.press("End");
  expect((await look(questions)).outline).toBe("solid");
});

test("AI visibility: the day field reads a day, not a US mask", async ({ page, request }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-day");
  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const dialog = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  const field = dialog.getByLabel("Or judge a day");
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveAttribute("placeholder", /^e\.g\. \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  await field.fill("22 December 2026");
  await expect(dialog.getByText(dayLabel("2026-12-22"), { exact: true })).toBeVisible();
  await field.fill("22/12/2026");
  await expect(dialog.getByText(dayLabel("2026-12-22"), { exact: true })).toBeVisible();
  await field.fill("someday");
  await dialog.getByRole("button", { name: "Check" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Write the day like");
  await expect(field).toHaveAttribute("aria-invalid", "true");
});

test("AI visibility: checking an unreadable day moves focus to the day field", async ({ page, request }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-day-focus");
  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const dialog = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  const field = dialog.getByLabel("Or judge a day");
  await field.fill("someday");
  await dialog.getByRole("button", { name: "Check" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Write the day like");
  await expect(field).toBeFocused();
});

test("AI visibility: the Scores intent control is one row of plain, readable segments", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r6-intent");
  const scores = await openView(page, "Scores and trend");
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect(intent.getByRole("button")).toHaveCount(4);
  for (const width of phoneWidths(isMobile)) {
    await atWidth(page, width);
    const layout = await intent.evaluate((group) => {
      const dialog = group.closest("dialog");
      const edge = dialog.getBoundingClientRect().right;
      const buttons = [...group.querySelectorAll("button")];
      const rest = buttons.filter((button) => button.getAttribute("aria-pressed") !== "true");
      return {
        labels: buttons.map((button) => button.innerText),
        rows: new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top))).size,
        clipped: buttons.filter(
          (button) => button.scrollWidth > button.clientWidth + 1 || button.getBoundingClientRect().right > edge + 1
        ).length,
        overflow: group.scrollWidth > group.clientWidth + 1 || dialog.scrollWidth > dialog.clientWidth + 1,
        disabled: buttons.filter((button) => button.disabled).length,
        faint: rest.filter(
          (button) =>
            getComputedStyle(button).opacity !== "1" ||
            getComputedStyle(button).color !== getComputedStyle(rest[0]).color
        ).length
      };
    });
    expect(layout).toEqual({
      labels: ["All intents", "Informational", "Commercial", "Transactional"],
      rows: 1,
      clipped: 0,
      overflow: false,
      disabled: 0,
      faint: 0
    });
  }
  const informational = intent.getByRole("button", { name: /^Info/ });
  await informational.click();
  await expect(informational).toHaveAttribute("aria-pressed", "true");
  await expect(
    scores.locator(".aiv-metrics > div", { hasText: "Questions in this view" }).locator("strong")
  ).toHaveText(/^\d+$/);
});

test("AI visibility: auto-tracking suggested questions is a switch, not a browser checkbox", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r6-switch");
  const follow = await openView(page, "Questions AI suggests next");
  const auto = follow.getByRole("switch", { name: /Track the most suggested ones for me/ });
  await expect(auto).toBeVisible();
  await expect(follow.locator('input[type="checkbox"]')).toHaveCount(0);
  await expect(auto).toHaveAttribute("aria-checked", "false");
  await expect(auto).toHaveClass(/app-switch/);
  await auto.click();
  await expect(auto).toHaveAttribute("aria-checked", "true");
  const box = await auto.boundingBox();
  const edge = await follow.evaluate((dialog) => dialog.getBoundingClientRect().right);
  expect(box.x + box.width).toBeLessThanOrEqual(edge);
});

test("AI visibility: a brand named after everyday words is flagged, and the flag clears once the name is distinctive", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-generic-brand", { host: "seo-tools.example" });
  const note = page.getByRole("note").filter({ hasText: "everyday word" });
  await expect(note).toContainText('"Seo Tools" is also an everyday word');
  await note.getByRole("button", { name: "Edit names" }).click();
  const drawer = page.getByRole("dialog", { name: "Questions and settings" });
  const brand = drawer.getByLabel("Brand name");
  await expect(brand).toHaveAccessibleDescription(/add the other names people call you/);
  await brand.fill("Seo Tools Quorvex");
  await expect(drawer.getByText(/is also an everyday word/)).toHaveCount(0);
  await expect(brand).not.toHaveAttribute("aria-describedby");
});

test("AI visibility: a check that asked each question once says so in the shared notice with a button that asks more", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-single-run");
  const note = page.getByRole("note").filter({ hasText: "Single run" });
  await expect(note).toContainText("each question was asked once per engine");
  await expect(note).toHaveClass(/\bnl-notice\b/);
  const box = await note.evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      border: parseFloat(css.borderTopWidth),
      radius: parseFloat(css.borderTopLeftRadius),
      tag: element.tagName
    };
  });
  expect(box).toEqual({ border: 1, radius: 8, tag: "DIV" });
  const action = note.getByRole("button", { name: /^Ask each question/ });
  await expect(action).toHaveClass(/\bapp-button-secondary\b/);
  const button = await action.evaluate((element) => {
    const css = getComputedStyle(element);
    return { border: parseFloat(css.borderTopWidth), height: element.offsetHeight };
  });
  expect(button.border).toBeGreaterThanOrEqual(1);
  expect(button.height).toBeGreaterThanOrEqual(32);
});

test("AI visibility: the single-run note's button opens settings with focus on times to ask each question", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-single-run-focus");
  const note = page.getByRole("note").filter({ hasText: "Single run" });
  await note.getByRole("button", { name: /^Ask each question/ }).click();
  const drawer = page.getByRole("dialog", { name: "Questions and settings" });
  const repeats = drawer.getByLabel("Times to ask each question per check");
  await expect(repeats).toBeFocused();
  await expect(repeats).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await page.getByRole("button", { name: "Add questions" }).click();
  await expect(drawer.getByLabel(/Questions to ask/)).toBeFocused();
});

test("AI visibility: times to ask, focused from the single-run note, sits clear of the drawer's edges with its label in view", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-single-run-room");
  const note = page.getByRole("note").filter({ hasText: "Single run" });
  await note.getByRole("button", { name: /^Ask each question/ }).click();
  const drawer = page.getByRole("dialog", { name: "Questions and settings" });
  const repeats = drawer.getByLabel("Times to ask each question per check");
  await expect(repeats).toBeFocused();
  await settle(page);
  const room = await repeats.evaluate((field) => {
    const body = field.closest(".side-panel-body").getBoundingClientRect();
    const label = document.querySelector(`label[for="${field.id}"]`).getBoundingClientRect();
    const box = field.getBoundingClientRect();
    return { above: Math.round(label.top - body.top), below: Math.round(body.bottom - box.bottom) };
  });
  expect(room.above, "the field's label is in view above it").toBeGreaterThanOrEqual(0);
  expect(room.below, "the field stops well short of the drawer's bottom edge").toBeGreaterThanOrEqual(48);
});

test("AI visibility: settings show the question mix and pull questions out of pasted notes", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-question-mix");
  await page.getByRole("button", { name: "Add questions" }).click();
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  const questions = settings.getByLabel(/Questions to ask/);
  await questions.fill("best trail running shoes\ntop trail shoes for beginners");
  await expect(settings.getByTestId("question-mix")).toContainText("2 category, 0 problem, 0 comparison, 0 brand");
  await expect(settings.getByTestId("question-mix")).toContainText("Biggest gap: 4 more problem questions");
  await settings.getByRole("button", { name: "Find questions in call notes, tickets or reviews" }).click();
  await settings
    .getByLabel("Paste sales-call notes, support tickets or reviews")
    .fill("Customer: Do these shoes work on wet rock?\nThanks for the call.");
  await settings.getByRole("button", { name: "Find questions", exact: true }).click();
  const found = settings.getByRole("list", { name: "Questions from your notes" });
  await expect(found).toContainText("Do these shoes work on wet rock?");
  await found.getByRole("button", { name: "Add" }).click();
  await expect(questions).toHaveValue(/Do these shoes work on wet rock\?/);
});

test("AI visibility: the question mix suggests missing questions built from the site's own brand and questions", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-question-mix-examples");
  await page.getByRole("button", { name: "Add questions" }).click();
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  await settings.getByLabel(/Questions to ask/).fill("best trail running shoes\ntop trail shoes for beginners");
  const mix = settings.getByTestId("question-mix");
  await expect(mix).toContainText(
    "Biggest gap: 4 more problem questions, like “how do I choose the right trail running shoes”."
  );
  await expect(mix).not.toContainText(/invoice/i);
});

test("AI visibility: settings show what the questions cost from the data allowance before saving", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-allowance-line");
  await page.getByRole("button", { name: "Add questions" }).click();
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  await settings.getByLabel(/Questions to ask/).fill("best trail running shoes\ntop trail shoes for beginners");
  const line = settings.getByTestId("allowance-line");
  await expect(line).toContainText(/These settings ask about \d+ answers a check, about \$\d+\.\d\d a month/);
  await expect(line).toContainText(/monthly allowance, which covers about \d+ sites? set up like this/);
});
