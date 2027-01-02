import { expect, test } from "./fixtures.mjs";

test.beforeEach(({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the widths are set here, so one project is enough");
  page.setDefaultTimeout(10_000);
});

const unreachable = () =>
  [...document.body.querySelectorAll("*")]
    .filter((box) => {
      if (!box.checkVisibility({ contentVisibilityAuto: true })) return false;
      const style = getComputedStyle(box);
      const across = box.scrollWidth - box.clientWidth > 1 && /auto|scroll/.test(style.overflowX);
      const down = box.scrollHeight - box.clientHeight > 4 && /auto|scroll/.test(style.overflowY);
      if (box.clientWidth <= 1 || !(across || down) || box.matches("textarea, select, input")) return false;
      if (!box.hasAttribute("data-more")) return true;
      if (box.matches("[role=tablist], [role=radiogroup], [role=menu], [role=listbox]")) return false;
      const named = box.matches("a, button, nav, ul, ol, [aria-label], [aria-labelledby]");
      return !box.hasAttribute("tabindex") || !named;
    })
    .map((box) => `${box.tagName}.${box.className}`);

for (const [width, height] of [
  [568, 320],
  [844, 390],
  [1440, 400]
]) {
  test(`the chat shows its question box whole in a ${width} by ${height} window`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/support?look=new");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    await page.locator("main .support-chat").click();
    const question = page.locator("#sfk-chat-message");
    await question.fill("How do I get a refund for a Fix Pack?");
    await expect(page.locator("#sfk-chat .sfk-chat-answer").first()).toBeAttached();
    for (const part of [page.locator("label[for=sfk-chat-message]"), question]) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    const send = page.locator("#sfk-chat .sfk-chat-send");
    await send.scrollIntoViewIfNeeded();
    await expect(send).toBeInViewport({ ratio: 1 });
  });
}

test("a side column that scrolls can be reached by keyboard and shows there is more below", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.goto("/support?look=new");
  const column = page.locator("main .support-top");
  await expect(column).toHaveAttribute("tabindex", "0");
  await expect(column).toHaveAttribute("data-more", "bottom");
  await expect(column).toHaveCSS("mask-image", /linear-gradient/);
  await column.focus();
  await page.keyboard.press("End");
  await expect(column).toHaveAttribute("data-more", "top");
});

test("a tool result that scrolls is a named tab stop until it fits again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/tools/keyword-density?look=new");
  const panel = page.locator(".tool-output-panel");
  await page
    .locator("main textarea")
    .first()
    .fill(Array.from({ length: 200 }, (_, index) => `word${index % 40} term${index % 25}`).join(" "));
  await expect(panel).toHaveAttribute("tabindex", "0");
  await expect(panel).toHaveAttribute("data-more", /bottom/);
  await expect(page.getByRole("region", { name: "Result" })).toHaveAttribute("tabindex", "0");
  await page.setViewportSize({ width: 1440, height: 5000 });
  await expect(panel).not.toHaveAttribute("tabindex", "0");
  await expect(panel).not.toHaveAttribute("data-more", /./);
});

test("every box that scrolls on the public pages is reachable and marked", async ({ page }) => {
  for (const [width, height] of [
    [1280, 500],
    [390, 700]
  ]) {
    await page.setViewportSize({ width, height });
    for (const path of ["/support", "/docs/api", "/demo", "/checks", "/tools/robots-txt", "/glossary"]) {
      await page.goto(`${path}?look=new`);
      for (const share of [0, 0.5, 1]) {
        await page.evaluate((at) => {
          window.scrollTo({ top: document.body.scrollHeight * at, behavior: "instant" });
        }, share);
        await expect.poll(() => page.evaluate(unreachable), `${path} at ${width}, ${share} down`).toEqual([]);
      }
    }
  }
});

test("filters and help search ignore quotes, backticks and brackets around a term", async ({ page }) => {
  for (const path of ["/checks", "/glossary", "/tools", "/docs/api"]) {
    await page.goto(`${path}?look=new`);
    const box = page.locator("main .list-filter");
    await expect(box).toHaveClass(/is-wired/);
    const status = box.getByRole("status", { includeHidden: true });
    await box.locator("input").fill("canonical");
    await expect(status, path).toHaveText(/match/);
    const found = await status.textContent();
    for (const term of ["“canonical”", "`canonical`", "[canonical]", "(canonical)"]) {
      await box.locator("input").fill("");
      await box.locator("input").fill(term);
      await expect(status, `${path} ${term}`).toHaveText(found);
    }
  }
  await page.goto("/docs?look=new");
  const search = page.getByRole("searchbox", { name: "Search the help centre" });
  const count = page.locator("#help-count");
  await expect(async () => {
    await search.fill("[`canonical`]");
    await expect(count).toHaveText(/^\d+ articles?$/, { timeout: 1000 });
  }).toPass();
});

for (const look of ["current", "new"])
  test(`a header menu that scrolls stays solid in the ${look} look`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    await page.goto(look === "new" ? "/pricing?look=new" : "/pricing");
    const button = page.locator("[data-site-menu]");
    const nav = page.locator("#site-nav");
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) !== "true") await button.press("Enter");
      await expect(nav).toBeVisible({ timeout: 500 });
    }).toPass();
    const group = nav.locator("[data-nav-group] > button").first();
    await group.press("Enter");
    await expect(group).toHaveAttribute("aria-expanded", "true");
    await expect(nav).toHaveAttribute("data-more", /bottom/);
    await expect(nav).toHaveCSS("mask-image", "none");
  });

test("a scrolling column drops its fade while it has keyboard focus and clears focused items from it", async ({
  page
}) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.goto("/support?look=new");
  const column = page.locator("main .support-top");
  await expect(column).toHaveCSS("mask-image", /linear-gradient/);
  await expect(column).toHaveCSS("scroll-padding-bottom", "72px");
  await page.keyboard.press("Tab");
  await column.focus();
  await expect(column).toHaveCSS("mask-image", "none");
});

test("a sideways row with only a little left to show keeps the full fade width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/integrations?look=new");
  const strip = page.locator("main .group-chips");
  await expect(strip).toHaveAttribute("data-more", "end");
  await strip.evaluate((row) => {
    row.scrollLeft = row.scrollWidth - row.clientWidth - 5;
  });
  await expect(strip).toHaveCSS("mask-image", /calc\(100% - 32px\)/);
});

test("a painted panel that keeps its shadow also shows there is more", async ({ page }) => {
  for (const [width, height, path] of [
    [1440, 700, "/tools/meta-tags"],
    [1024, 768, "/tools/serp-preview"]
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${path}?look=new`);
    const panel = page.locator(".tool-output-panel");
    await expect(panel).toHaveAttribute("data-more", "bottom");
    await expect(panel).toHaveCSS("box-shadow", /0px -12px 12px -12px inset, rgba/);
    await expect(panel).toHaveCSS("mask-image", "none");
    expect(await panel.evaluate((el) => getComputedStyle(el, "::after").position)).toBe("sticky");
    await page.setViewportSize({ width, height: 5000 });
    await expect(panel).not.toHaveCSS("box-shadow", /inset/);
    await expect(panel).not.toHaveCSS("box-shadow", "none");
  }
});

test("a header menu that scrolls adds no tab stop or group name", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 300 });
  await page.goto("/pricing?look=new");
  const trigger = page.locator("#site-nav [data-nav-group] > button").first();
  const menu = page.locator(".site-nav-menu").first();
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.press("Enter");
    await expect(menu).toHaveAttribute("data-more", /bottom/, { timeout: 500 });
  }).toPass();
  for (const name of ["tabindex", "role", "aria-label"]) await expect(menu).not.toHaveAttribute(name, /./);
});

test("a scrolling dialog with controls is not a tab stop of its own and fades none of them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/pricing?look=new");
  await page.waitForFunction(() => document.querySelector('script[src="/scroll-boxes.js"]'));
  await page.evaluate(() => {
    const tall = '<div style="height:900px"></div>';
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div role="dialog" aria-label="Test">
        <div id="held" style="height:200px;overflow:auto"><h2>The fix</h2><button>Show all lines</button>${tall}</div>
        <div id="bare" style="height:200px;overflow:auto"><h2>Notes</h2>${tall}</div>
      </div>`
    );
  });
  const held = page.locator("#held");
  await expect(held).toHaveAttribute("data-more", "bottom");
  await expect(held).not.toHaveAttribute("tabindex", /./);
  await expect(held).not.toHaveAttribute("aria-label", /./);
  await expect(held).toHaveCSS("mask-image", "none");
  await expect(held).toHaveCSS("box-shadow", /inset/);
  await expect(page.locator("#bare")).toHaveAttribute("tabindex", "0");
});
