import { expect, test } from "./fixtures.mjs";

const TOKEN = "x".repeat(900);

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

const TOUCH = (width) => ({ hasTouch: true, isMobile: true, viewport: { width, height: 900 } });

test("on a phone the header checker sets a long header value on its own row in the code face, in whole tokens", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.route("**/api/tools/live", (route) =>
    route.fulfill({
      json: {
        url: "https://acme-widgets.example/nope",
        finalUrl: "https://acme-widgets.example/nope",
        status: 404,
        headers: { "content-type": "text/plain;charset=UTF-8", server: "nginx" }
      }
    })
  );
  await page.goto("/tools/http-header-checker");
  await page.getByLabel("Page URL").fill("https://acme-widgets.example/nope");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const tiles = page.locator("[data-tool-output] .tool-stats > div");
  await expect(tiles.last().locator("dt")).toHaveText("content-type");
  const shape = await page.locator("[data-tool-output] .tool-stats").evaluate((list) => {
    const tile = [...list.children].find((node) => node.querySelector("dt").textContent === "content-type");
    const value = getComputedStyle(tile.querySelector("dd"));
    return {
      full: Math.abs(tile.getBoundingClientRect().width - list.getBoundingClientRect().width) <= 1,
      mono: /mono/i.test(value.fontFamily),
      size: parseFloat(value.fontSize),
      lines: Math.round(tile.querySelector("dd").getBoundingClientRect().height / parseFloat(value.lineHeight))
    };
  });
  expect(shape).toEqual({ full: true, mono: true, size: 14, lines: 1 });
  await context.close();
});

test("a very long word is cut to two lines in the word counter and to about 60 characters in a tool note, with the whole value kept in its title", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(320));
  await page.goto("/tools/word-counter");
  await page.locator("#tool-text").fill(TOKEN);
  const longest = page.locator("[data-tool-output] .tool-stats > div", { hasText: "Longest word" }).locator("dd");
  await expect(longest).toHaveAttribute("title", TOKEN);
  const box = await longest.evaluate((node) => ({
    height: node.getBoundingClientRect().height,
    size: parseFloat(getComputedStyle(node).fontSize)
  }));
  expect(box.height).toBeLessThanOrEqual(box.size * 1.5 * 2 + 1);
  await page.goto("/tools/hreflang");
  await page.locator("#tool-entries").fill(`${TOKEN} | https://ridgeline.example/`);
  const clip = page.locator("[data-tool-output] .note-error .note-clip").first();
  await expect(clip).toHaveAttribute("title", TOKEN);
  expect((await clip.textContent()).length).toBeLessThanOrEqual(60);
  const note = await page.locator("[data-tool-output] .note-error").first().boundingBox();
  expect(note.height).toBeLessThan(400);
  await context.close();
});

test("every scrolling region on the sample report has its own name", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, { viewport: { width: 1440, height: 900 } });
  await page.goto("/demo");
  const names = await page
    .locator("main [role='region']")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  expect(names.length).toBeGreaterThan(3);
  expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  await context.close();
});

test("on a phone the home crawl map's fix code is a named region that shows every line whole, with nothing left to scroll", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(320));
  await page.goto("/");
  const code = page.getByRole("region", { name: "Fix code" });
  await expect(code).toBeVisible();
  expect(await code.evaluate((node) => node.closest("[aria-hidden='true']"))).toBeNull();
  expect(await code.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await code.evaluate((node) => getComputedStyle(node).maskImage)).toBe("none");
  await context.close();
});

for (const width of [1280, 1440])
  test(`at ${width}px the API reference gives its endpoint list at least 300px, so most endpoint names sit on one line`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, { viewport: { width, height: 900 } });
    await page.goto("/docs/api");
    const nav = await page.locator("main .side-api").boundingBox();
    expect(nav.width).toBeGreaterThanOrEqual(299);
    const share = await page.locator("main .side-api").evaluate((list) => {
      for (const fold of list.querySelectorAll("details")) fold.open = true;
      const names = [...list.querySelectorAll("[data-filter-item] > a")].map((link) => {
        const range = document.createRange();
        range.selectNodeContents(link.lastChild);
        return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
      });
      return names.filter((lines) => lines === 1).length / names.length;
    });
    expect(share).toBeGreaterThan(0.6);
    await context.close();
  });

test("each change in an opened changelog week starts with a New, Changed or Fixed tag", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, { viewport: { width: 1440, height: 900 } });
  await page.goto("/changelog");
  const week = page.locator("main .changelog-week").first();
  await week.locator("details.fold > summary").click();
  const items = week.locator(":is(.week-top, .check-list) > li");
  expect(await items.count()).toBeGreaterThan(3);
  const tags = await items.evaluateAll((nodes) => nodes.map((node) => node.firstElementChild?.textContent));
  expect(tags.filter((tag) => !["New", "Changed", "Fixed"].includes(tag))).toEqual([]);
  const gap = await page.locator("main .changelog-week .check-list").evaluateAll((lists) => {
    const [first, second] = [...lists.find((list) => list.children.length > 1).children];
    return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  await context.close();
});

for (const width of [1440, 320]) {
  test(`changes behind a week's fold look like the ones above it under one date, ${width}px wide`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, { viewport: { width, height: 900 } });
    await page.goto("/changelog");
    for (const at of [0, 1]) {
      const week = page.locator("main .changelog-week").nth(at);
      await week.locator("details.fold > summary").click();
      const { looks, dates } = await week.evaluate((node) => ({
        looks: [...node.querySelectorAll("li")].map((item) => {
          const style = getComputedStyle(item);
          const marker = getComputedStyle(item, "::before");
          const left = Math.round(item.getBoundingClientRect().left);
          return [left, style.color, style.borderTopWidth, marker.content, marker.width, marker.backgroundColor].join();
        }),
        dates: [...node.querySelectorAll("h3")].map((heading) => heading.textContent)
      }));
      expect(looks.length).toBeGreaterThan(3);
      expect([...new Set(looks)]).toHaveLength(1);
      expect(dates).toEqual([...new Set(dates)]);
    }
    await context.close();
  });
}

test("on a phone a shortened address in a redirect result leaves no ellipsis alone on a line", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/tools/redirect-checker");
  const rule = await page.evaluate(() => {
    const host = document.querySelector("[data-tool-output]") || document.querySelector("main");
    host.insertAdjacentHTML(
      "beforeend",
      '<div class="verdict"><dl class="tool-measure"><div><dd><code><span class="note-clip">a…b</span></code></dd></div></dl></div>'
    );
    return getComputedStyle(host.querySelector(".tool-measure .note-clip")).wordBreak;
  });
  expect(rule).toBe("break-all");
  await context.close();
});
