import { expect, test } from "./fixtures.mjs";

const open = async (browser, baseURL, path, width, options = {}) => {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 }, ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
};

const oneProject = (testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");

const brokenWords = (nodes) =>
  nodes.flatMap((node) => {
    const walker = document.createTreeWalker(node, document.defaultView.NodeFilter.SHOW_TEXT);
    const found = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (text.parentElement.closest("code")) continue;
      for (const token of text.data.matchAll(/\S+/g)) {
        if (/[/:]/.test(token[0])) continue;
        for (const match of token[0].matchAll(/[A-Za-z]{2,}/g)) {
          const range = document.createRange();
          range.setStart(text, token.index + match.index);
          range.setEnd(text, token.index + match.index + match[0].length);
          if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) found.push(match[0]);
        }
      }
    }
    return found;
  });

for (const width of [320, 390]) {
  test(`at ${width}px the sample report's raw vs rendered readings keep whole words and fit the screen`, async ({
    browser,
    baseURL
  }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await open(browser, baseURL, "/demo#pages", width);
    const tables = page.locator("#pages table.demo-proof, #pages table.demo-page-table");
    expect(await tables.count()).toBeGreaterThanOrEqual(2);
    const cells = await tables.evaluateAll((nodes) =>
      nodes.reduce((sum, table) => sum + table.querySelectorAll("tbody :is(th, td)").length, 0)
    );
    expect(cells).toBeGreaterThan(10);
    const words = await page
      .locator("#pages table.demo-proof tbody :is(th, td), #pages table.demo-page-table tbody td")
      .evaluateAll(brokenWords);
    expect(words).toEqual([]);
    const first = page.locator("#pages table.demo-proof tbody tr").first();
    const [field, raw, rendered] = await Promise.all(
      ["th", "td >> nth=0", "td >> nth=1"].map((cell) => first.locator(cell).boundingBox())
    );
    expect(raw.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
    expect(rendered.y).toBeGreaterThanOrEqual(raw.y + raw.height - 1);
    const lines = await page
      .locator("#pages table.demo-page-table tbody tr")
      .evaluateAll((rows) =>
        rows.map((row) => new Set([...row.cells].map((cell) => Math.round(cell.getBoundingClientRect().top))).size)
      );
    expect(lines.length).toBeGreaterThan(10);
    expect(Math.max(...lines)).toBe(2);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await context.close();
  });
}

for (const width of [390, 1440]) {
  test(`at ${width}px every repair queue card puts its severity on its own line above the title`, async ({
    browser,
    baseURL
  }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await open(browser, baseURL, "/demo#queue", width);
    const heads = await page.locator(".demo-queue-head").evaluateAll((items) =>
      items.map((head) => {
        const badge = head.querySelector(".demo-sev").getBoundingClientRect();
        const title = head.querySelector("strong").getBoundingClientRect();
        return { below: title.top >= badge.bottom - 1, left: Math.round(title.left - badge.left) };
      })
    );
    expect(heads.length).toBeGreaterThan(5);
    expect(heads.filter((head) => !head.below)).toEqual([]);
    expect(new Set(heads.map((head) => head.left)).size).toBe(1);
    await context.close();
  });
}

test("at 1440px the API reference lists parameters as stacked rows beside the request code", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/docs/api#createAudit", 1440);
  const endpoint = page.locator("#createAudit");
  await expect(endpoint.locator("table")).toHaveCount(0);
  const list = endpoint.locator("ul.api-param-list");
  await expect(list).toBeVisible();
  const url = list.locator("> li").first();
  await expect(url.locator(".api-param-name")).toHaveText("url");
  await expect(url.locator(".api-param-type")).toHaveText("string");
  await expect(url.locator(".api-param-required")).toHaveText("Required");
  const rows = await list.locator("> li").evaluateAll((items) =>
    items.map((item) => {
      const head = item.querySelector(".api-param-head");
      const parts = [...head.children].map((part) => part.getBoundingClientRect());
      const text = item.querySelector(".api-param-text")?.getBoundingClientRect();
      return {
        name: item.querySelector(".api-param-name").textContent,
        oneLine: new Set(parts.map((part) => Math.round(part.top))).size === 1,
        typeLines: Math.round(head.querySelector(".api-param-type").getBoundingClientRect().height / 16),
        textBelow: !text || text.top >= head.getBoundingClientRect().bottom - 1,
        divider: getComputedStyle(item).borderBottomWidth
      };
    })
  );
  expect(rows.length).toBeGreaterThan(5);
  expect(rows.filter((row) => !row.oneLine || row.typeLines > 1 || !row.textBelow)).toEqual([]);
  expect(new Set(rows.map((row) => row.divider))).toEqual(new Set(["1px"]));
  const [listBox, codeBox] = [await list.boundingBox(), await endpoint.locator("details.api-examples").boundingBox()];
  expect(codeBox.x).toBeGreaterThanOrEqual(listBox.x + listBox.width);
  await expect(endpoint.locator("details.api-examples pre.api-code").first()).toBeVisible();
  await context.close();
});

test("at 820px the blog index's last card fills its row", async ({ browser, baseURL }, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/blog", 820);
  const rows = page.locator("main .post-grid > .post-row");
  const boxes = await rows.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
  const band = await page.locator("main .post-grid").evaluate((node) => node.getBoundingClientRect().toJSON());
  const last = boxes.at(-1);
  const rowMates = boxes.filter((box) => Math.abs(box.top - last.top) < 1);
  const right = Math.max(...rowMates.map((box) => box.right));
  expect(right).toBeGreaterThanOrEqual(band.right - 1);
  await context.close();
});

test("at 1440px the featured blog post puts its date above a larger title and its one summary beside it", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/blog", 1440);
  const featured = page.locator("main .post-grid > .post-row").first();
  const box = await featured.boundingBox();
  const middle = box.x + box.width / 2;
  const [time, title, summary, read] = await Promise.all(
    ["> time", "> a", "> span", "> .post-read"].map((part) => featured.locator(part).boundingBox())
  );
  await expect(featured.locator("> .post-read")).toHaveText(/^\d+ min read$/);
  await expect(featured.locator("p, span")).toHaveCount(2);
  expect(time.x).toBeLessThan(middle);
  expect(Math.abs(time.x - title.x)).toBeLessThan(1);
  expect(time.y + time.height).toBeLessThanOrEqual(title.y + 1);
  expect(Math.abs(read.y - time.y)).toBeLessThan(4);
  expect(summary.x).toBeGreaterThan(middle - 40);
  const card = page.locator("main .post-grid > .post-row").nth(1);
  const [cardTime, cardTitle] = await Promise.all(["> time", "> a"].map((part) => card.locator(part).boundingBox()));
  expect(cardTime.y + cardTime.height).toBeLessThanOrEqual(cardTitle.y + 1);
  const sizes = await Promise.all(
    [featured, card].map((row) => row.locator("> a").evaluate((node) => parseFloat(getComputedStyle(node).fontSize)))
  );
  expect(sizes[0]).toBeGreaterThanOrEqual(36);
  expect(sizes[0]).toBeGreaterThan(sizes[1]);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(featured.locator("> .post-read")).toBeVisible();
  const [phoneTime, phoneRead] = await Promise.all(
    ["> time", "> .post-read"].map((part) => featured.locator(part).boundingBox())
  );
  expect(Math.abs(phoneRead.y - phoneTime.y)).toBeLessThan(4);
  await context.close();
});

test("at 1440px the help center lists its sections up top and lays articles three to a row", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/docs", 1440);
  const jumps = page.getByRole("navigation", { name: "Help sections" }).getByRole("link");
  const sections = page.locator("main .help-category:not([hidden])");
  await expect(jumps).toHaveCount(await sections.count());
  const nav = await page.getByRole("navigation", { name: "Help sections" }).boundingBox();
  expect(nav.y + nav.height).toBeLessThan(900);
  await jumps.filter({ hasText: "Agencies" }).click();
  await expect(page).toHaveURL(/#agency$/);
  const agencies = page.locator("#agency");
  await expect(agencies.getByRole("heading", { level: 2, name: "Agencies" })).toBeInViewport();
  await expect(
    agencies.getByRole("link", { name: "Only allow sign-ins and API keys from approved networks" })
  ).toHaveCount(1);
  await expect(
    page.locator("#plans").getByRole("link", { name: "Only allow sign-ins and API keys from approved networks" })
  ).toHaveCount(0);
  const tops = await page
    .locator("#connect .help-cards > li")
    .evaluateAll((items) => items.slice(0, 3).map((item) => Math.round(item.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await context.close();
});

const DESKTOP_TARGETS = [
  ["/demo", "main .demo-breakdown tbody th a", true],
  ["/checks", "main .check-area > summary"],
  ["/terms", "main .legal-toc a"],
  ["/templates/robots-txt-ai-crawlers", "main .growth-crumbs a, main .growth-note a"],
  ["/pricing", ".site-foot nav > a"]
];

for (const width of [1024, 1440]) {
  test(`at ${width}px list links, contents entries and folds are at least 24px tall`, async ({
    browser,
    baseURL
  }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await open(browser, baseURL, "/", width);
    for (const [path, selector, fold] of DESKTOP_TARGETS) {
      await page.goto(path);
      if (fold) await page.locator(".demo-score-fold > summary").click();
      const heights = await page
        .locator(selector)
        .evaluateAll((items) =>
          items.filter((item) => item.getClientRects().length).map((item) => item.getBoundingClientRect().height)
        );
      expect(heights.length, path).toBeGreaterThan(0);
      expect(Math.min(...heights), path).toBeGreaterThanOrEqual(24);
    }
    await context.close();
  });
}

test("on a touch phone the tool buttons, the Menu button and the help center's lists are at least 44px", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/tools/meta-tags", 390, { hasTouch: true, isMobile: true });
  expect(await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)).toBe(true);
  const sizes = async (selector) =>
    page
      .locator(selector)
      .evaluateAll((items) =>
        items
          .filter((item) => item.getClientRects().length)
          .map((item) => ({ w: item.getBoundingClientRect().width, h: item.getBoundingClientRect().height }))
      );
  const tools = await sizes("main :is(.tool-panel-head, .tool-code-actions) .btn");
  expect(tools.length).toBeGreaterThanOrEqual(3);
  expect(Math.min(...tools.map((size) => size.h))).toBeGreaterThanOrEqual(44);
  const [menu] = await sizes(".site-header .site-menu-button");
  expect(Math.min(menu.w, menu.h)).toBeGreaterThanOrEqual(44);
  await page.goto("/docs/first-audit");
  await page.locator("details.help-jump > summary").click();
  const side = await sizes("main details.help-jump li a");
  expect(side.length).toBeGreaterThan(5);
  expect(Math.min(...side.map((size) => size.h))).toBeGreaterThanOrEqual(44);
  await page.goto("/docs");
  const cards = await sizes("main .help-cards > li > a");
  expect(Math.min(...cards.map((size) => size.h))).toBeGreaterThanOrEqual(44);
  await context.close();
});

const FILTERS = [
  ["/docs", "#help-q"],
  ["/glossary", "main .list-filter input"],
  ["/integrations", "main .list-filter input"],
  ["/tools", "main .list-filter input"],
  ["/checks", "main .list-filter input"]
];

test("every filtered list says nothing matches with the same panel and a Clear search that brings the list back", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/", 390);
  const looks = new Set();
  for (const [path, field] of FILTERS) {
    await page.goto(path);
    const input = page.locator(field);
    await input.fill("zzqxv nothing here at all");
    const empty = page.locator("main .filter-empty");
    await expect(empty, path).toBeVisible();
    await expect(empty.locator("p"), path).toContainText("Nothing matches. Try another word");
    looks.add(
      await empty.evaluate((node) => {
        const style = getComputedStyle(node);
        const text = getComputedStyle(node.querySelector("p"));
        return [style.backgroundColor, style.borderRadius, style.paddingLeft, text.fontSize, text.color].join(" ");
      })
    );
    const gap = await input.evaluate((node) => {
      const rules = [...document.styleSheets].flatMap((sheet) => {
        try {
          return [...sheet.cssRules];
        } catch {
          return [];
        }
      });
      const cancel = rules.filter(
        (rule) =>
          rule.selectorText?.includes("::-webkit-search-cancel-button") &&
          rule.selectorText.split(",").some((one) => {
            try {
              return node.matches(one.replace(/::-webkit-search-cancel-button/, ""));
            } catch {
              return false;
            }
          })
      );
      return Math.max(0, ...cancel.map((rule) => parseFloat(rule.style.marginLeft) || 0));
    });
    expect(gap, path).toBeGreaterThanOrEqual(8);
    if (path === "/integrations") await expect(page.locator("main .group-chips")).toBeHidden();
    await empty
      .getByRole("button", { name: "Clear search" })
      .or(empty.getByRole("link", { name: "Clear search" }))
      .click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(empty).toBeHidden();
    if (path === "/integrations") await expect(page.locator("main .group-chips")).toBeVisible();
  }
  expect([...looks]).toHaveLength(1);
  await context.close();
});

test("on a 390px phone each check area's count stays on one line", async ({ browser, baseURL }, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/checks", 390);
  const counts = await page.locator("main .check-area > summary > span").evaluateAll((spans) =>
    spans.map((span) => ({
      text: span.textContent,
      lines: new Set(
        [
          ...(() => {
            const range = document.createRange();
            range.selectNodeContents(span);
            return range.getClientRects();
          })()
        ].map((rect) => Math.round(rect.top))
      ).size
    }))
  );
  expect(counts.length).toBeGreaterThan(5);
  expect(counts.filter((count) => count.lines > 1)).toEqual([]);
  await context.close();
});

for (const width of [320, 390]) {
  test(`at ${width}px the plan comparison's labels are at least 12px`, async ({ browser, baseURL }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await open(browser, baseURL, "/pricing", width);
    const sizes = await page
      .locator("main table.compare thead th span:not(.sr-only)")
      .evaluateAll((spans) => spans.map((span) => parseFloat(getComputedStyle(span).fontSize)));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    await context.close();
  });
}

const REFERENCE = [
  "/terms",
  "/privacy",
  "/dpa",
  "/security",
  "/accessibility",
  "/docs",
  "/docs/first-audit",
  "/docs/api",
  "/glossary",
  "/glossary/canonical-tag",
  "/blog/soft-404-errors",
  "/issues/missing-h1",
  "/issues/broken-links"
];

test("at 1440px reference pages take a 40px headline and legal, help and glossary pages end without the call-to-action band", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/", 1440);
  const h1 = () => page.locator("main h1").evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  for (const path of REFERENCE) {
    await page.goto(path);
    expect(await h1(), path).toBeLessThanOrEqual(40);
    if (/^\/(terms|privacy|dpa|security|accessibility|docs|glossary)/.test(path))
      await expect(page.locator(".site-cta"), path).toHaveCount(0);
  }
  for (const path of ["/security", "/accessibility"]) {
    await page.goto(path);
    const end = page.locator("main .site-end");
    await expect(end.getByRole("heading", { name: "Questions about this page?" })).toBeVisible();
    await expect(end.getByRole("link", { name: "Contact support" })).toBeVisible();
  }
  await page.goto("/docs/first-audit");
  await expect(page.locator("main .site-end").getByRole("link", { name: /Check a page/ })).toBeVisible();
  for (const [path, heading] of [
    ["/glossary", "See these terms on your own pages."],
    ["/glossary/canonical-tag", "See it on your own pages."]
  ]) {
    await page.goto(path);
    const end = page.locator("main .site-end");
    await expect(end.getByRole("heading", { name: heading }), path).toBeVisible();
    await expect(end.getByRole("link", { name: /Check a page/ }), path).toBeVisible();
  }
  await page.goto("/pricing");
  expect(await h1(), "/pricing").toBeGreaterThanOrEqual(56);
  await expect(page.locator(".site-cta"), "/pricing").toHaveCount(1);
  await page.goto("/issues/missing-h1");
  await expect(page.locator(".site-cta"), "/issues/missing-h1").toHaveCount(1);
  await context.close();
});
