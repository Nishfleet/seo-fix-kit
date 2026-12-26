import { expect, test } from "./fixtures.mjs";
import { trackedSite, openView, unnamedSite, phoneWidths, atWidth } from "./support/ai-visibility-site.mjs";

test("AI visibility: the resting page reads calmly", async ({ page, request, isMobile }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-rest");
  await expect(page.getByText(/Last checked \d{1,2} [A-Z][a-z]{2,} \d{4}/)).toBeVisible();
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

test("AI visibility: a share of no mentions reads as missing, not 0%", async ({ page, request }, testInfo) => {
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

test("AI visibility: the missed tab counts what it says and Show all names the total", async ({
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

test("AI visibility: Competitors keeps each figure whole and says when nobody is named", async ({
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

test("AI visibility: the resting page draws no empty bars or rows", async ({ page, request, isMobile }, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-r5-rest");
  const main = page.locator(".aiv-nl .nl-cols-main .nl-card").first();
  await expect(main.getByText("No brand named yet")).toBeVisible();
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

test("AI visibility: the status key shows at every width and each state has its own mark", async ({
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
    await expect(key).toContainText("Not checked");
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
