import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function trackedSite(
  page,
  request,
  testInfo,
  tag,
  { host = "acme-widgets.example", competitors = "globex.com, initech.io" } = {}
) {
  test.slow();
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill(host);
  await page.getByLabel(/Competitors/).fill(competitors);
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByText(/First check starts within 15 minutes\./)).toBeVisible();
  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
}

async function openView(page, name) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await page
    .getByRole("dialog", { name: "Insights" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("AI visibility round 3: the resting page reads calmly", async ({ page, request, isMobile }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-rest");
  const figure = page.locator(".aiv-nl-rate strong");
  expect(await figure.evaluate((element) => getComputedStyle(element).fontSize)).toBe("28px");
  const noAnswer = page.locator('.aiv-nl-table .aiv-dot[data-state="error"]').first();
  if (await noAnswer.count()) {
    const style = await noAnswer.evaluate((element) => {
      const css = getComputedStyle(element);
      return { opacity: css.opacity, border: css.borderTopStyle, slash: css.backgroundImage.includes("gradient") };
    });
    expect(style).toEqual({ opacity: "1", border: "solid", slash: true });
  }
  const rows = page.locator(".aiv-nl-table tbody tr").filter({ has: page.locator(".aiv-instead:visible") });
  if (isMobile && (await rows.count())) {
    const row = rows.first();
    const named = await row.locator(".aiv-instead").evaluate((element) => element.getBoundingClientRect().left);
    const engine = await row
      .locator(".aiv-dot-col")
      .first()
      .evaluate((element) => {
        const css = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const inner = box.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
        const before = parseFloat(getComputedStyle(element, "::before").width) || 0;
        const content = before + element.querySelector(".aiv-dot").getBoundingClientRect().width + 6;
        const start = css.textAlign === "center" ? (inner - content) / 2 : 0;
        return box.left + parseFloat(css.paddingLeft) + Math.max(0, start);
      });
    expect(Math.abs(engine - named)).toBeLessThan(2);
  }
});

test("AI visibility round 3: the Sources drawer fits and has one Export per section", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-sources");
  const sources = await openView(page, "Sources AI cites");
  const list = sources.getByRole("list", { name: "Cited sites ranked by value for money" });
  await expect(list).toBeVisible();
  const edge = await sources.evaluate((element) => element.getBoundingClientRect().right);
  const overflow = await list.evaluate(
    (element, right) =>
      [...element.querySelectorAll("*")]
        .filter((node) => node.getBoundingClientRect().right > right + 1)
        .map((node) => node.textContent),
    edge
  );
  expect(overflow).toEqual([]);
  expect(await sources.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("ai-sources-drawer.png") });
  for (const title of ["Sites the answers cite most", "Where to get cited, best value first"]) {
    const heading = sources.getByRole("heading", { name: title });
    const section = heading.locator("xpath=..");
    await expect(section.locator("summary", { hasText: "Export" })).toHaveCount(1);
    const [head, menu] = await Promise.all([
      heading.boundingBox(),
      section.locator(".table-export-menu").boundingBox()
    ]);
    expect(Math.abs(head.y + head.height / 2 - (menu.y + menu.height / 2))).toBeLessThan(12);
  }
});

test("AI visibility round 3: drawers open without a focus ring and have a dark scrim", async ({
  page,
  request
}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await trackedSite(page, request, testInfo, "aiv-r3-dark");
  const dialog = await openView(page, "Competitors");
  const ring = await dialog
    .getByRole("button", { name: "Close" })
    .evaluate((element) => element.matches(":focus-visible"));
  expect(ring).toBe(false);
  const look = await dialog.evaluate((element) => ({
    scrim: getComputedStyle(element, "::backdrop").backgroundColor,
    surface: getComputedStyle(element).backgroundColor,
    page: getComputedStyle(document.body).backgroundColor
  }));
  expect(look.scrim).toBe("rgba(2, 6, 12, 0.64)");
  expect(look.surface).not.toBe(look.page);
  expect(look.surface).toBe("rgb(26, 38, 56)");
});

test("AI visibility round 3: pills are neutral and the intent filter wraps", async ({ page, request }, testInfo) => {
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

test("AI visibility round 3: a drawer opened from a link focuses itself and dates read as a day", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-link");
  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const dialog = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => document.activeElement === element)).toBe(true);
  await dialog.getByLabel("Or judge a day").fill("2026-12-22");
  await expect(dialog.getByText("22 Dec", { exact: true })).toBeVisible();
  await page.goto("/beta/ai-visibility?look=new&view=followups");
  await expect(
    page
      .getByRole("dialog")
      .getByText(/No suggested questions yet|after “/)
      .first()
  ).toBeVisible();
});

const unnamedSite = (page, request, testInfo, tag) =>
  trackedSite(page, request, testInfo, tag, { host: "orbitbikes.example", competitors: "Velocity Cycles, Trailhaus" });

test("AI visibility round 4: a share of no mentions reads as missing, not 0%", async ({ page, request }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r4-share");
  await expect(page.getByRole("list", { name: "Who gets named" })).toHaveCount(0);
  const competitors = await openView(page, "Competitors");
  const voice = competitors.getByRole("list", { name: "Share of voice" });
  await expect(voice.locator("li").first()).toContainText("Not named or cited yet");
  await expect(voice).not.toContainText("0%");
  await expect(competitors).not.toContainText("—");
  await page.keyboard.press("Escape");
  const scores = await openView(page, "Scores and trend");
  await expect(scores.locator(".aiv-metrics > div", { hasText: "Share of voice" }).locator("strong")).toHaveText("–");
});

test("AI visibility round 4: the missed tab counts what it says and Show all names the total", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r4-missed");
  const tabs = page.getByRole("tablist", { name: "Filter questions" });
  await expect(tabs.getByRole("tab", { name: /Missed by an engine/ })).toHaveCount(0);
  const all = Number(await tabs.getByRole("tab", { name: /^All/ }).locator("span").textContent());
  const missedTab = tabs.getByRole("tab", { name: /^Not named in every answer/ });
  const missed = Number(await missedTab.locator("span").textContent());
  const more = page.getByRole("button", { name: `Show all ${all}` });
  if (all > 8) {
    await expect(page.getByText(`Showing 8 of ${all}.`)).toBeVisible();
    await more.click();
  }
  const table = page.getByRole("table", { name: "Each question, per engine" });
  await expect(table.locator("tbody tr")).toHaveCount(all);
  const counted = await table
    .locator("tbody tr")
    .evaluateAll(
      (rows) =>
        rows.filter((row) =>
          [...row.querySelectorAll(".aiv-dot-col .aiv-sr")].some((cell) =>
            /^Not named|^Named in \d+ of/.test(cell.textContent)
          )
        ).length
    );
  expect(missed).toBe(counted);
});

test("AI visibility round 4: drawers keep one card, link their links and fit the phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r4-drawers");
  const scores = await openView(page, "Scores and trend");
  const sharedEdge = isMobile ? "0px" : "1px";
  expect(await scores.evaluate((element) => getComputedStyle(element).borderLeftWidth)).toBe(sharedEdge);
  await page.goto("/beta/ai-visibility?look=new&view=scores");
  await expect(scores).toBeVisible();
  const edge = await scores.evaluate((element) => {
    const css = getComputedStyle(element);
    return { focused: document.activeElement === element, outline: css.outlineStyle, border: css.borderLeftWidth };
  });
  expect(edge).toEqual({ focused: true, outline: "none", border: sharedEdge });
  const fills = await scores
    .locator(".aiv-metrics, .aiv-metrics > div")
    .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundColor));
  expect(new Set(fills)).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
  const intent = scores.getByRole("group", { name: "Intent" });
  const layout = await intent.evaluate((group) => {
    const box = group.getBoundingClientRect();
    const buttons = [...group.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
    return {
      rows: new Set(buttons.map((button) => Math.round(button.top))).size,
      cut: buttons.filter((button) => button.right > box.right + 1 || button.height > 40).length
    };
  });
  expect(layout).toEqual({ rows: 1, cut: 0 });
  await page.keyboard.press("Escape");
  const sources = await openView(page, "Sources AI cites");
  const totals = sources.locator(".aiv-gpt-totals div").first();
  await expect(totals).toContainText("Doesn't search");
  expect(await totals.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await page.keyboard.press("Escape");
  const next = await openView(page, "What to do next");
  const open = next.locator(".aiv-recs li", { hasText: "Business Hub" }).getByRole("link", { name: "Open it" });
  await expect(open).toBeVisible();
  const colors = await open.evaluate((link) => ({
    link: getComputedStyle(link).color,
    text: getComputedStyle(link.parentElement).color
  }));
  expect(colors.link).not.toBe(colors.text);
  const community = next.locator("li", { hasText: /cited \d+ times?/ });
  for (const row of await community.all()) {
    const label = (await row.locator("strong").textContent()).trim();
    await expect(row.getByRole("link", { name: label, exact: true })).toHaveCount(0);
  }
});

test("AI visibility round 4: a demand link opens a drawer and the side cards line up", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r4-demand");
  const side = page.getByRole("complementary", { name: "Citations and next step" });
  await expect(side.locator(".nl-card")).toHaveCount(1);
  await expect(side.getByRole("heading", { name: "Cited as a source" })).toBeVisible();
  await expect(side.getByRole("heading", { name: "Next step" })).toBeVisible();
  if (!isMobile) {
    const [main, card] = await Promise.all([
      page.locator(".aiv-nl .nl-cols-main .nl-card").first().boundingBox(),
      side.locator(".nl-card").boundingBox()
    ]);
    expect(Math.abs(main.y - card.y)).toBeLessThan(2);
  }
  await page.goto("/beta/ai-visibility?look=new&view=demand");
  const demand = page.getByRole("dialog", { name: "AI search demand" });
  await expect(demand).toBeVisible();
  await expect(demand.getByRole("button", { name: /Show AI search volume|See the other insights/ })).toBeVisible();
});

const phoneWidths = (isMobile) => (isMobile ? [412, 360] : [null]);

async function atWidth(page, width) {
  if (width) await page.setViewportSize({ width, height: 860 });
}

test("AI visibility round 5: Competitors keeps each figure whole and says when nobody is named", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-competitors");
  const competitors = await openView(page, "Competitors");
  const voice = competitors.getByRole("list", { name: "Share of voice" });
  await expect(voice).not.toContainText("named 0, cited 0");
  await expect(voice).not.toContainText("– ·");
  await expect(voice.locator("li")).toHaveText([
    /Not named or cited yet$/,
    /Not named or cited yet$/,
    /Not named or cited yet$/
  ]);
  await expect(voice.locator(".aiv-bar")).toHaveCount(0);
  const figures = competitors.locator("td.aiv-figure");
  await expect(figures.first()).toContainText("%");
  for (const width of phoneWidths(isMobile)) {
    await atWidth(page, width);
    const lines = await figures.evaluateAll((cells) =>
      cells.map((cell) => {
        const count = (node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
          return new Set(rects.map((rect) => Math.round(rect.top))).size;
        };
        const part = cell.querySelector(".aiv-range");
        return { cell: count(cell), range: part ? count(part) : 1 };
      })
    );
    expect(lines.every((line) => line.range === 1 && line.cell <= (isMobile ? 2 : 1))).toBe(true);
    const spill = await competitors.evaluate((dialog) => {
      const edge = dialog.querySelector(".side-panel-head button").getBoundingClientRect().right;
      return [...dialog.querySelectorAll(".aiv-drawer-body *")]
        .filter((node) => node.getBoundingClientRect().right > edge + 1)
        .map((node) => node.className || node.tagName);
    });
    expect(spill).toEqual([]);
  }
});

test("AI visibility round 5: the Scores intent filter shows every option in full", async ({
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

test("AI visibility round 5: settings copy names only the asked engines and the field rests on a hairline", async ({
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

test("AI visibility round 5: the day field reads a day, not a US mask", async ({ page, request }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-day");
  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const dialog = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  const field = dialog.getByLabel("Or judge a day");
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveAttribute("placeholder", /^e\.g\. \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  await field.fill("22 Dec 2026");
  await expect(dialog.getByText("22 Dec", { exact: true })).toBeVisible();
  await field.fill("22/12/2026");
  await expect(dialog.getByText("22 Dec", { exact: true })).toBeVisible();
  await field.fill("someday");
  await dialog.getByRole("button", { name: "Check" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Write the day like");
  await expect(field).toHaveAttribute("aria-invalid", "true");
});

test("AI visibility round 5: the resting page draws no empty bars or rows", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-rest");
  const main = page.locator(".aiv-nl .nl-cols-main .nl-card").first();
  await expect(main.getByText("No brand was named in these answers yet")).toBeVisible();
  await expect(main.locator(".aiv-nl-bar")).toHaveCount(0);
  const side = page.getByRole("complementary", { name: "Citations and next step" }).locator(".nl-card");
  const spare = await side.evaluate((card) => {
    const last = card.lastElementChild.getBoundingClientRect().bottom;
    return card.getBoundingClientRect().bottom - parseFloat(getComputedStyle(card).paddingBottom) - last;
  });
  expect(spare).toBeLessThan(4);
  const empty = page.locator('.aiv-nl-table td.aiv-instead[data-empty="true"]');
  await expect(empty.first()).toBeAttached();
  const shown = await empty.evaluateAll(
    (cells) => cells.filter((cell) => cell.getBoundingClientRect().height > 0).length
  );
  if (isMobile) expect(shown).toBe(0);
  else expect(shown).toBeGreaterThan(0);
});

test("AI visibility round 5: Sources keeps Placement with its value", async ({ page, request, isMobile }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-placement");
  const sources = await openView(page, "Sources AI cites");
  const basis = sources.locator(".aiv-cited-basis").first();
  await expect(basis).toBeVisible();
  for (const width of phoneWidths(isMobile)) {
    await atWidth(page, width);
    const tops = await basis.evaluate((row) => [
      Math.round(row.querySelector("dt").getBoundingClientRect().top),
      Math.round(row.querySelector("dd").getClientRects()[0].top)
    ]);
    expect(Math.abs(tops[0] - tops[1])).toBeLessThan(4);
  }
});

test("AI visibility round 6: the status key shows at every width and each state has its own mark", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r6-key");
  const key = page.locator(".aiv-nl-key");
  for (const width of phoneWidths(isMobile)) {
    await atWidth(page, width);
    await expect(key).toBeVisible();
    await expect(key).toContainText("Named in every answer");
    await expect(key).toContainText("No answer");
    const marks = await key.locator(".aiv-dot").evaluateAll((dots) =>
      dots.map((dot) => {
        const css = getComputedStyle(dot);
        const box = dot.getBoundingClientRect();
        return {
          size: Math.round(box.width),
          look: [css.borderTopStyle, css.backgroundImage, css.backgroundColor].join("|"),
          dashed: css.borderTopStyle === "dashed",
          inside: box.right <= window.innerWidth && box.left >= 0
        };
      })
    );
    expect(marks).toHaveLength(4);
    expect(new Set(marks.map((mark) => mark.look)).size).toBe(4);
    for (const mark of marks) expect(mark).toMatchObject({ dashed: false, inside: true });
    expect(Math.min(...marks.map((mark) => mark.size))).toBeGreaterThanOrEqual(10);
    const row = page.locator('.aiv-nl-table .aiv-dot[data-state="missing"]').first();
    const keyMissing = await key.locator('.aiv-dot[data-state="missing"]').evaluate((dot) => {
      const css = getComputedStyle(dot);
      return [css.borderTopStyle, css.backgroundImage, css.width].join("|");
    });
    if (await row.count()) {
      expect(
        await row.evaluate((dot) => {
          const css = getComputedStyle(dot);
          return [css.borderTopStyle, css.backgroundImage, css.width].join("|");
        })
      ).toBe(keyMissing);
    }
  }
});

test("AI visibility round 6: the Scores intent control is one row of plain, readable segments", async ({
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

test("AI visibility round 6: auto-tracking suggested questions is a switch, not a browser checkbox", async ({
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
