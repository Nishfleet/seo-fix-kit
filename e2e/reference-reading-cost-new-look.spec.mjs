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

const RESTYLE_BUDGET = 600;

test("opening All endpoints on a phone restyles the endpoint list, not the whole API reference", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/docs/api", 390, { hasTouch: true, isMobile: true });
  const toggle = page.locator("details.api-jump > summary");
  await expect(toggle).toBeVisible();
  const ops = page.locator("main article.api-op");
  expect(await ops.count()).toBeGreaterThan(100);
  const openInsideHas = await page.evaluate(() => {
    const found = [];
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.selectorText && /:has\([^)]*\[open\]/.test(rule.selectorText)) found.push(rule.selectorText);
        if (rule.cssRules) walk(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return found;
  });
  expect(openInsideHas, "an open attribute inside :has() restyles the whole page on every fold").toEqual([]);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.evaluate(
    () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)))
  );
  await browser.startTracing(page, { categories: ["devtools.timeline"] });
  await toggle.tap();
  await expect(page.locator("details.api-jump")).toHaveAttribute("open", "");
  await page.evaluate(
    () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)))
  );
  const trace = JSON.parse((await browser.stopTracing()).toString());
  const tapStart = Math.min(
    ...trace.traceEvents
      .filter(
        (event) => event.name === "EventDispatch" && ["pointerdown", "touchstart"].includes(event.args?.data?.type)
      )
      .map((event) => event.ts)
  );
  expect(Number.isFinite(tapStart)).toBe(true);
  const restyled = trace.traceEvents
    .filter((event) => event.name === "UpdateLayoutTree" && event.ts >= tapStart)
    .reduce((sum, event) => sum + (event.args?.elementCount || 0), 0);
  expect(restyled).toBeGreaterThan(0);
  expect(restyled).toBeLessThan(RESTYLE_BUDGET);
  await expect(page.locator("details.api-jump details[data-filter-group] > summary").first()).toBeVisible();
  await context.close();
});

const codeBlocks = (page) =>
  page.locator("main pre").evaluateAll((blocks) =>
    blocks
      .filter((block) => block.getClientRects().length)
      .map((block) => ({
        label: block.getAttribute("aria-label"),
        tabindex: block.getAttribute("tabindex"),
        role: block.getAttribute("role"),
        attachment: getComputedStyle(block).backgroundAttachment,
        overflows: block.scrollWidth > block.clientWidth + 1
      }))
  );

for (const [width, path, overflowing, fold] of [
  [1440, "/docs/api#createAudit", "#createAudit pre.api-code"],
  [390, "/docs/api#createAudit", "#createAudit pre.api-code", "#createAudit .api-examples > summary"]
]) {
  test(`at ${width}px a code line wider than its block shows a scroll shadow and scrolls from the keyboard`, async ({
    browser,
    baseURL
  }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await open(browser, baseURL, path, width);
    if (fold) await page.locator(fold).click();
    const block = page.locator(overflowing).first();
    await block.scrollIntoViewIfNeeded();
    const blocks = await codeBlocks(page);
    expect(blocks.filter((item) => item.overflows).length).toBeGreaterThan(0);
    expect(blocks.filter((item) => !item.attachment.startsWith("local, local, scroll, scroll"))).toEqual([]);
    expect(blocks.filter((item) => item.tabindex !== "0" || !item.role || !item.label)).toEqual([]);
    expect(await block.evaluate((node) => node.scrollWidth > node.clientWidth + 1)).toBe(true);
    await block.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => block.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await context.close();
  });
}

test("code reads at 13px or more on the sample report, agent skills, the robots.txt tester and the API reference", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/demo", 1440);
  for (const path of ["/demo", "/agent-skills", "/tools/robots-txt-tester", "/docs/api", "/docs/api-keys"]) {
    await page.goto(path);
    const small = await page.locator("main :is(pre, code, kbd, samp)").evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getClientRects().length && node.textContent.trim())
        .map((node) => [
          node.tagName,
          node.textContent.trim().slice(0, 30),
          parseFloat(getComputedStyle(node).fontSize)
        ])
        .filter(([, , size]) => size < 13)
    );
    expect(small, path).toEqual([]);
  }
  await context.close();
});

test("card summaries on the glossary and help center are 15px in the site's one secondary grey, and check severities are 13px", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await open(browser, baseURL, "/integrations", 1440);
  const grey = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ink-2)";
    document.querySelector("main").append(probe);
    return getComputedStyle(probe).color;
  });
  for (const [path, selector] of [
    ["/glossary", "main .growth-terms > li > span"],
    ["/docs", "main .help-cards > li > span"],
    ["/issues", "main .issue-cards span"]
  ]) {
    await page.goto(path);
    const styles = await page
      .locator(selector)
      .evaluateAll((nodes) =>
        nodes.map((node) => `${getComputedStyle(node).color} ${parseFloat(getComputedStyle(node).fontSize)}`)
      );
    expect(styles.length, path).toBeGreaterThan(3);
    expect(new Set(styles), path).toEqual(new Set([`${grey} 15`]));
  }
  await page.goto("/checks");
  const severities = await page
    .locator("main .check-sev")
    .evaluateAll((nodes) => [...new Set(nodes.map((node) => parseFloat(getComputedStyle(node).fontSize)))]);
  expect(severities).toEqual([13]);
  await context.close();
});

const loneCards = (page) =>
  page.locator("main .help-category:not([hidden]) .help-cards").evaluateAll((lists) =>
    lists.flatMap((list) => {
      const cards = [...list.children].filter((card) => card.getClientRects().length);
      const rows = new Map();
      for (const card of cards) {
        const top = Math.round(card.getBoundingClientRect().top);
        rows.set(top, [...(rows.get(top) || []), card]);
      }
      const width = list.getBoundingClientRect().width;
      return [...rows.values()]
        .filter((row) => row.length === 1 && row[0].getBoundingClientRect().width < width - 1)
        .map((row) => `${list.closest("section").id}: ${row[0].querySelector("strong").textContent}`);
    })
  );

for (const width of [1024, 1440, 820]) {
  test(`at ${width}px no help center section ends on a lone card, before or after a search`, async ({
    browser,
    baseURL
  }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await open(browser, baseURL, "/docs", width);
    const columns = await page
      .locator("main .help-category .help-cards")
      .first()
      .evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(" ").length);
    expect(columns).toBeGreaterThan(1);
    expect(await loneCards(page)).toEqual([]);
    await page.locator("#help-q").fill("report");
    await expect(page.locator("#help-count")).toHaveText(/\d+ articles?/);
    expect(await loneCards(page)).toEqual([]);
    await context.close();
  });
}
