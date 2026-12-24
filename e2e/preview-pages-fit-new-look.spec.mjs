import { expect, test } from "./fixtures.mjs";

const TOUCH = (width, height = 900) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });

async function shortTargets(page, selector) {
  return page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getClientRects().length && node.getBoundingClientRect().height < 40)
        .map((node) => `${node.textContent.trim().slice(0, 40)} ${Math.round(node.getBoundingClientRect().height)}`)
    );
}

test("a first visit with only the preview cookie opens the new home page and remembers the look @old-look", async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext();
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  const response = await page.goto("/");
  expect(await response.text()).toMatch(/<html data-boot="new"/);
  await expect(page.locator(".nh h1")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("seofixkit-look"))).toBe("new");
  await context.close();
});

test("on a 320px phone the home crawl map keeps the site name clear of the score", async ({ browser }) => {
  const context = await browser.newContext({ ...TOUCH(320, 700), reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/?look=new");
  const host = page.locator(".crawl-demo-host");
  await host.scrollIntoViewIfNeeded();
  const [textRight, scoreLeft] = await host.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].map((rect) => rect.right);
    return [
      Math.max(...lines),
      node.closest(".crawl-demo-head").querySelector(".crawl-demo-score").getBoundingClientRect().left
    ];
  });
  expect(textRight).toBeLessThanOrEqual(scoreLeft);
  await context.close();
});

for (const width of [1024, 820, 390]) {
  test(`at ${width}px the chat launcher never sits over a public page, and the footer offers support`, async ({
    browser
  }) => {
    const context = await browser.newContext(TOUCH(width));
    const page = await context.newPage();
    for (const path of ["/pricing", "/check", "/docs", "/support"]) {
      await page.goto(`${path}?look=new`);
      await page.waitForFunction(() => document.querySelector("#sfk-chat"));
      await expect(page.locator("#sfk-chat .sfk-chat-toggle"), path).toBeHidden();
      await expect(page.locator(".site-foot a[href$='/support']"), path).toHaveCount(1);
    }
    await context.close();
  });
}

test("on a wide screen the chat launcher sits in the margin beside the content", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  for (const path of ["/pricing", "/check"]) {
    await page.goto(`${path}?look=new`);
    const toggle = page.locator("#sfk-chat .sfk-chat-toggle");
    await expect(toggle).toBeVisible();
    const box = await toggle.boundingBox();
    const right = await page
      .locator("main > :not(.hero)")
      .evaluateAll((nodes) =>
        Math.max(
          ...nodes.flatMap((node) =>
            [...node.querySelectorAll("*")].map((child) => child.getBoundingClientRect().right)
          )
        )
      );
    expect(box.x, path).toBeGreaterThanOrEqual(right);
  }
  await context.close();
});

test("on a touch screen list rows, standalone links and checklist boxes are at least 40px to tap", async ({
  browser
}) => {
  const context = await browser.newContext(TOUCH(1024));
  const page = await context.newPage();
  await page.goto("/docs?look=new");
  expect(await shortTargets(page, "main .help-cards > li > a")).toEqual([]);
  await page.goto("/issues/broken-links?look=new");
  expect(await shortTargets(page, "main .issue-cards > li > a")).toEqual([]);
  await page.goto("/roadmap?look=new");
  expect(await shortTargets(page, "main .roadmap-item > a")).toEqual([]);
  await page.goto("/integrations/microsoft-clarity?look=new");
  expect(await shortTargets(page, "main .growth-note > a")).toEqual([]);
  await page.goto("/pricing?look=new");
  expect(await shortTargets(page, "main .case-band p > a")).toEqual([]);
  await page.goto("/tools/seo-checklist?look=new");
  expect(await shortTargets(page, "main .tools-lede > a, main .checklist-item a")).toEqual([]);
  const box = page.locator("main .checklist-item input").first();
  const at = await box.boundingBox();
  const centre = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  const ticks = await page.evaluate(
    ({ x, y }) =>
      [
        [x - 18, y],
        [x + 18, y],
        [x, y - 18],
        [x, y + 18]
      ].map(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest(".checklist-item"))),
    centre
  );
  expect(ticks).toEqual([true, true, true, true]);
  await page.mouse.click(centre.x - 18, centre.y);
  await expect(box).toBeChecked();
  await context.close();
});

test("the open phone menu offers Check a page once", async ({ browser }) => {
  const context = await browser.newContext(TOUCH(390, 800));
  const page = await context.newPage();
  await page.goto("/pricing?look=new");
  await page.locator(".site-menu-button").click();
  await expect(page.locator("#site-nav[data-open]")).toBeVisible();
  await expect(page.getByRole("link", { name: "Check a page", exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator("#site-nav .nav-cta")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".site-header .header-cta")).toBeVisible();
  await context.close();
});

test("a code block that scrolls sideways on a phone can be reached with the keyboard and has a name", async ({
  browser
}) => {
  const context = await browser.newContext(TOUCH(390, 800));
  const page = await context.newPage();
  await page.goto("/docs/webhooks?look=new");
  const blocks = page.locator("main pre");
  expect(await blocks.count()).toBeGreaterThan(0);
  for (const block of await blocks.all()) {
    await expect(block).toHaveAttribute("tabindex", "0");
    expect(await block.getAttribute("aria-label")).toBeTruthy();
  }
  const scrolls = await blocks.evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth));
  expect(scrolls.length).toBeGreaterThan(0);
  await context.close();
});

test("the glossary and the check catalogue can be searched, and a match inside a closed group shows", async ({
  page
}) => {
  await page.goto("/glossary?look=new");
  const glossary = page.getByRole("searchbox", { name: "Find a term" });
  await glossary.fill("canonical");
  await expect(page.locator("main [data-filter-item]").filter({ visible: true }).first()).toContainText(/canonical/i);
  await expect(page.locator("main [role='status']")).toHaveText(/\d+ match/);
  await glossary.fill("zzzz-nothing");
  await expect(page.locator("main .list-filter-empty")).toBeVisible();
  await page.goto("/checks?look=new");
  const checks = page.getByRole("searchbox", { name: "Find a check" });
  await checks.fill("Missing H1");
  const hit = page.locator("main .check-list a", { hasText: "Missing H1" });
  await expect(hit).toBeVisible();
  await checks.fill("");
  await expect(hit).toBeHidden();
});

test.describe("tool pages and the not-found page in the preview", () => {
  test.use({ allowFailedRequests: true });

  test("show everything at once with the preview script blocked", async ({ page }) => {
    await page.route("**/new-look-site.js", (route) => route.abort());
    for (const [path, shows] of [
      ["/tools/meta-tags", "main .tool-workspace [data-tool-output]"],
      ["/tools/redirect-checker", "main .tool-workspace [data-tool-run]"],
      ["/tools/seo-checklist", "main .checklist-item"],
      ["/no-such-page-here", "main h1"]
    ]) {
      await page.goto(`${path}?look=new`);
      await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
      expect(
        await page
          .locator(shows)
          .first()
          .evaluate((node) => getComputedStyle(node).visibility),
        path
      ).toBe("visible");
      expect(
        await page
          .locator("main > *")
          .evaluateAll((nodes) => nodes.filter((node) => getComputedStyle(node).visibility === "hidden").length),
        path
      ).toBe(0);
    }
  });
});
