import { dayLabel, expect, test } from "./fixtures.mjs";
import { trackedSite, openView, unnamedSite, phoneWidths, atWidth } from "./support/ai-visibility-site.mjs";

test("AI visibility: the Sources drawer fits and has one Export per section", async ({ page, request }, testInfo) => {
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

test("AI visibility: drawers open without a focus ring and have a dark scrim", async ({ page, request }, testInfo) => {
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

test("AI visibility: a drawer opened from a link focuses itself and dates read as a day", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-link");
  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const dialog = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => document.activeElement === element)).toBe(true);
  await dialog.getByLabel("Or judge a day").fill("2026-12-22");
  await expect(dialog.getByText(dayLabel("2026-12-22"), { exact: true })).toBeVisible();
  await page.goto("/beta/ai-visibility?look=new&view=followups");
  await expect(
    page
      .getByRole("dialog")
      .getByText(/No suggested questions yet|after “/)
      .first()
  ).toBeVisible();
});

test("AI visibility: drawers keep one card, link their links and fit the phone", async ({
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

test("AI visibility: a demand link opens a drawer and the side cards line up", async ({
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

test("AI visibility: Sources keeps Placement with its value", async ({ page, request, isMobile }, testInfo) => {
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

test("Scores and trend says plainly when no answer names you and labels both filters' first choice", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-drawer-zero");
  const scores = await openView(page, "Scores and trend");
  await expect(scores).not.toContainText("Questions that name you: 0%");
  await expect(scores).toContainText("Branded questions: no answer names you yet.");
  const firsts = await scores
    .locator(".aiv-segment-controls [role=group]")
    .evaluateAll((groups) => groups.map((group) => group.querySelector("button").innerText.trim()));
  expect(firsts).toEqual(["All", "All intents"]);
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect(intent.getByRole("button", { name: "Informational" })).toBeVisible();
  if (isMobile)
    expect(await intent.evaluate((group) => group.scrollWidth <= group.clientWidth + 1 && group.clientWidth > 0)).toBe(
      true
    );
});

test("Competitors puts its Export on the Share of voice heading row", async ({ page, request }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-drawer-export");
  const competitors = await openView(page, "Competitors");
  const heading = competitors.getByRole("heading", { level: 3, name: "Share of voice" });
  await expect(heading).toBeVisible();
  const exportButton = competitors.locator(".table-export-summary").first();
  const [head, button] = await Promise.all([heading.boundingBox(), exportButton.boundingBox()]);
  const middle = (rect) => (rect ? rect.y + rect.height / 2 : 0);
  expect(Math.abs(middle(head) - middle(button))).toBeLessThan(12);
  expect((button?.x || 0) > (head?.x || 0)).toBe(true);
});

test("AI visibility: opening Add questions while Insights slides shut keeps focus on the questions field", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-focus-handoff");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Insights" }).click();
  await expect(page.getByRole("dialog", { name: "Insights" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add questions" }).click();
  const dialog = page.getByRole("dialog", { name: "Questions and settings" });
  await expect(dialog).toBeVisible();
  const questions = dialog.getByLabel(/^Questions to ask/);
  await expect(questions).toBeFocused();
  await expect(page.locator(".side-panel[data-closing], .side-panel-scrim")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(questions).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("table", { name: "Each question, per engine" }).locator(".aiv-question").first().click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add questions" }).click();
  await expect(questions).toBeFocused();
  await expect(page.locator(".side-panel[data-closing], .side-panel-scrim")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(questions).toBeFocused();
});
