import AxeBuilder from "@axe-core/playwright";
import { proofCaseHtml } from "../worker/routes/pages.js";
import { summarizeOwnHistory } from "../worker/lib/own-score-history.js";
import { expect, test } from "./fixtures.mjs";

const TOUCH = (width, height = 900) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });
const DESK = (width, height = 900) => ({ viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("every comparison's Which to pick fold shows a plus when closed and a minus when open", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/vs");
  const summaries = page.locator("main details.compare-pick > summary");
  expect(await summaries.count()).toBeGreaterThanOrEqual(10);
  const sign = (node) => getComputedStyle(node, "::after").content;
  expect(
    new Set(await summaries.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node, "::after").content)))
  ).toEqual(new Set(['"+"']));
  const first = summaries.first();
  const row = await first.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const parent = node.parentElement.getBoundingClientRect();
    return { display: getComputedStyle(node).display, right: Math.round(parent.right - box.right) };
  });
  expect(row).toEqual({ display: "flex", right: 0 });
  await first.click();
  expect(await first.evaluate(sign)).toBe('"−"');
  await context.close();

  const touch = await newLook(browser, baseURL, TOUCH(390));
  await touch.page.goto("/vs");
  const height = await touch.page
    .locator("main details.compare-pick > summary")
    .first()
    .evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBeGreaterThanOrEqual(44);
  await touch.context.close();
});

const HISTORY = summarizeOwnHistory([
  { day: "2026-11-02", score: 81, findings: 9 },
  { day: "2026-11-12", score: 84, findings: 7 },
  { day: "2026-11-24", score: 72, findings: 14 },
  { day: "2026-12-10", score: 92, findings: 3 },
  { day: "2026-12-23", score: 95, findings: 2 }
]);

async function proofWithHistory(page) {
  await page.route("**/proof", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const section = proofCaseHtml("", null, [], { newLook: true }, HISTORY).match(
      /<section class="receipt own-history"[\s\S]*?<\/section>/
    )[0];
    const anchor = html.indexOf("<section>\n        <h2>How to read this page</h2>");
    expect(anchor).toBeGreaterThan(0);
    await route.fulfill({ response, body: html.slice(0, anchor) + section + html.slice(anchor) });
  });
  await page.goto("/proof");
}

test("the case study's own daily audits get a section heading like the page's others and prose at reading width", async ({
  browser,
  baseURL
}) => {
  for (const options of [DESK(1440), TOUCH(390)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    await proofWithHistory(page);
    const region = page.getByRole("region", { name: "Our own site, audited every day", exact: true });
    await expect(region).toBeVisible();
    const style = (node) => {
      const css = getComputedStyle(node);
      return {
        size: css.fontSize,
        weight: css.fontWeight,
        tracking: css.letterSpacing,
        transform: css.textTransform,
        color: css.color
      };
    };
    const heading = await region.getByRole("heading", { level: 2 }).evaluate(style);
    const sibling = await page.getByRole("heading", { level: 2, name: "How to read this page" }).evaluate(style);
    expect(heading).toEqual(sibling);
    expect(parseFloat(heading.size)).toBeGreaterThanOrEqual(20);
    const prose = await region.locator(":scope > p").boundingBox();
    expect(prose.width).toBeLessThanOrEqual(680);
    await context.close();
  }
});

test("no issue library section ends on a lone card next to an empty cell", async ({ browser, baseURL }) => {
  for (const width of [1024, 1440]) {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/issues");
    const lone = await page.locator("main ul.issue-cards").evaluateAll((lists) =>
      lists.flatMap((list) => {
        const rows = new Map();
        for (const item of list.children) {
          const box = item.getBoundingClientRect();
          const y = Math.round(box.top);
          rows.set(y, [...(rows.get(y) || []), box.width]);
        }
        const width = list.getBoundingClientRect().width;
        return [...rows.values()]
          .filter((row) => row.length === 1 && row[0] < width - 2)
          .map(() => `${list.closest("section").id}: ${list.children.length} cards`);
      })
    );
    expect(lone).toEqual([]);
    await context.close();
  }
});

async function cardsOpenTheirPage(page, path, selector) {
  await page.goto(path);
  const cards = page.locator(selector);
  expect(await cards.count()).toBeGreaterThan(0);
  const card = cards.first();
  await expect(card.locator("a")).toHaveCount(1);
  const href = await card.locator("a").getAttribute("href");
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  await page.mouse.click(box.x + box.width - 6, box.y + box.height - 6);
  await expect(page).toHaveURL(href);
}

test("a whole issue or help card, not just its title, opens its page", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await cardsOpenTheirPage(page, "/issues", "main .issue-cards > li");
  await cardsOpenTheirPage(page, "/issues/internal-links", "main .issue-cards > li");
  await cardsOpenTheirPage(page, "/docs/first-audit", "main .help-cards.related-list > li");

  await page.goto("/issues");
  const card = page.locator("main .issue-cards > li").first();
  const rest = await card.evaluate((node) => getComputedStyle(node).borderTopColor);
  await card.hover();
  await expect.poll(() => card.evaluate((node) => getComputedStyle(node).borderTopColor)).not.toBe(rest);
  await context.close();
});

test("the free tools' Example and Clear buttons show a border and a fill at rest, like the secondary buttons", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/tools/utm-builder");
  for (const name of ["Example", "Clear"]) {
    const look = await page.getByRole("button", { name, exact: true }).evaluate((node) => {
      const css = getComputedStyle(node);
      return { fill: css.backgroundColor, border: css.borderTopColor, width: css.borderTopWidth };
    });
    expect(look).toEqual({ fill: "rgb(255, 255, 255)", border: "rgb(219, 226, 235)", width: "1px" });
  }
  await context.close();
});

test("the agency tools summary's scroll box has a name of its own, apart from its section's", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/best-seo-tools-for-agencies");
  await expect(page.getByRole("region", { name: "At a glance", exact: true })).toHaveAttribute("id", "at-a-glance");
  await expect(page.getByRole("region", { name: "At a glance table, scrolls sideways", exact: true })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withRules(["landmark-unique"]).analyze();
  expect(violations.map((violation) => violation.nodes.map((node) => node.target))).toEqual([]);
  await context.close();
});

test("template cards read at the 15px card text with 13px tags", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/templates");
  const sizes = (selector) =>
    page.locator(selector).evaluateAll((nodes) => [...new Set(nodes.map((node) => getComputedStyle(node).fontSize))]);
  expect(await sizes("main .growth-card p")).toEqual(["15px"]);
  expect(await sizes("main .growth-card .growth-tag")).toEqual(["13px"]);
  await context.close();
});

test("the support headline is 40px wherever the two columns show", async ({ browser, baseURL }) => {
  for (const width of [1100, 1179, 1440]) {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/support");
    const h1 = await page.locator("main h1").evaluate((node) => getComputedStyle(node).fontSize);
    expect(`${width}: ${h1}`).toBe(`${width}: 40px`);
    await context.close();
  }
});

for (const motion of ["reduce", "no-preference"]) {
  test(`on a phone the home crawl map shows three sections and folds the rest behind See all sections (motion ${motion})`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, { ...TOUCH(390, 844), reducedMotion: motion });
    await page.goto("/?look=new");
    const demo = page.locator(".nh .crawl-demo");
    await expect(demo.locator(".crawl-demo-row").first()).toBeVisible();
    const rows = demo.locator(".crawl-demo-row");
    await expect(rows).toHaveCount(7);
    expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(3);
    await expect(demo.locator(".crawl-demo-legend")).toBeVisible();
    await expect(demo.locator(".crawl-demo-fix")).toBeVisible();
    const code = await demo.locator(".crawl-demo-fix pre").evaluate((node) => ({
      cut: node.scrollWidth > node.clientWidth,
      signs: [...node.querySelectorAll("ins")].map((line) => line.textContent.trim().charAt(0))
    }));
    expect(code).toEqual({ cut: false, signs: ["+", "+"] });
    const card = await demo.locator(".crawl-demo-card").boundingBox();
    expect(card.height).toBeLessThan(640);
    const more = page.getByRole("button", { name: "See all sections of the crawl map" });
    await expect(more).toHaveAttribute("aria-expanded", "false");
    expect((await more.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await more.click();
    await expect(page.getByRole("button", { name: "Show fewer sections of the crawl map" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(7);
    await expect(demo.locator(".crawl-demo-legend")).toBeVisible();
    const drawn = await rows
      .last()
      .locator("canvas")
      .evaluate((node) => node.width > 0 && node.height > 0);
    expect(drawn).toBe(true);
    await context.close();
  });
}

test("on a wide screen the home crawl map shows every section and no See all sections button", async ({
  browser,
  baseURL
}) => {
  for (const motion of ["reduce", "no-preference"]) {
    const { context, page } = await newLook(browser, baseURL, { ...DESK(1440), reducedMotion: motion });
    await page.goto("/?look=new");
    const rows = page.locator(".nh .crawl-demo-row");
    await expect(rows.first()).toBeVisible();
    expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(7);
    await expect(page.locator(".nh .crawl-demo-legend")).toBeVisible();
    await expect(page.locator(".nh .crawl-demo-more")).toBeHidden();
    await expect(page.locator(".nh .crawl-demo > figcaption")).toBeVisible({ visible: motion !== "reduce" });
    await context.close();
  }
});

test("each agent skill card opens its skill from anywhere on it, and the quoted asks in a row start on one line", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/agent-skills");
  const cards = page.locator("main ul.skill-grid > li");
  expect(await cards.count()).toBeGreaterThan(10);
  const misses = await cards.evaluateAll((items) =>
    items.flatMap((item) => {
      const box = item.getBoundingClientRect();
      const link = item.querySelector("p:last-child > a");
      return [
        [box.left + 6, box.top + 6],
        [box.right - 6, box.bottom - 6]
      ]
        .filter(([x, y]) => {
          item.scrollIntoView({ block: "center" });
          const fresh = item.getBoundingClientRect();
          const point = document.elementFromPoint(x - box.left + fresh.left, y - box.top + fresh.top);
          return point?.closest("a") !== link;
        })
        .map(() => item.id);
    })
  );
  expect(misses).toEqual([]);
  const rows = await cards.evaluateAll((items) => {
    const byRow = new Map();
    for (const item of items) {
      const key = `${item.parentElement.closest("section").id}:${Math.round(item.getBoundingClientRect().top)}`;
      byRow.set(key, [
        ...(byRow.get(key) || []),
        Math.round(item.querySelector(".skill-ask").getBoundingClientRect().top)
      ]);
    }
    return [...byRow.values()].filter((asks) => new Set(asks).size > 1);
  });
  expect(rows).toEqual([]);
  await context.close();
});

test("support keeps its contact column beside the text from 1024px", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1024));
  await page.goto("/support");
  const head = await page.locator("main .aside-page-head").boundingBox();
  const aside = await page.locator("main > .support-top").boundingBox();
  const main = await page.locator("main").boundingBox();
  expect(aside.x).toBeGreaterThan(head.x + head.width);
  expect(Math.abs(aside.x + aside.width - (main.x + main.width))).toBeLessThanOrEqual(80);
  await context.close();
});

test("the case study's own daily audits panel has even padding, room above its fold, and dates that stay whole", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await proofWithHistory(page);
  const region = page.getByRole("region", { name: "Our own site, audited every day", exact: true });
  const gaps = await region.evaluate((section) => {
    const box = section.getBoundingClientRect();
    const heading = section.querySelector("h2").getBoundingClientRect();
    const facts = section.querySelector("dl").getBoundingClientRect();
    const fold = section.querySelector("details").getBoundingClientRect();
    return {
      top: Math.round(heading.top - box.top),
      bottom: Math.round(box.bottom - fold.bottom),
      aboveFold: Math.round(fold.top - facts.bottom)
    };
  });
  expect(Math.abs(gaps.bottom - gaps.top)).toBeLessThanOrEqual(12);
  expect(gaps.aboveFold).toBeGreaterThanOrEqual(8);
  await context.close();

  const phone = await newLook(browser, baseURL, TOUCH(320));
  await proofWithHistory(phone.page);
  const broken = await phone.page
    .locator(".own-history dd time")
    .evaluateAll((dates) => dates.filter((date) => date.getClientRects().length > 1).map((date) => date.textContent));
  expect(broken).toEqual([]);
  await phone.context.close();
});

test("the press kit and accessibility statement set each section's heading in a column beside its content on a wide screen", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  for (const path of ["/press", "/accessibility"]) {
    await page.goto(path);
    const sections = await page.locator("main > section.band").evaluateAll((bands) =>
      bands.map((band) => {
        const heading = band.querySelector(":scope > h2").getBoundingClientRect();
        const content = band.querySelector(":scope > h2 ~ :not([hidden])").getBoundingClientRect();
        return { beside: content.left > heading.right, sameTop: Math.abs(content.top - heading.top) < 40 };
      })
    );
    expect(sections.length).toBeGreaterThanOrEqual(3);
    expect(sections).toEqual(sections.map(() => ({ beside: true, sameTop: true })));
  }
  await context.close();
});

test("the HTTP header checker marks a 404 as a thing to fix with a red tile and no tile left alone", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.route("**/api/tools/live", (route) =>
    route.fulfill({
      json: {
        url: "https://shop.example/gone",
        finalUrl: "https://shop.example/gone",
        status: 404,
        headers: { "content-type": "text/html", "cache-control": "no-cache", server: "cloudflare" }
      }
    })
  );
  await page.goto("/tools/http-header-checker");
  await page.getByLabel("Page URL").fill("https://shop.example/gone");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const output = page.locator("[data-tool-output]");
  await expect(output.locator(".tool-status")).toHaveText("1 thing to fix");
  const tile = output.locator(".tool-stats > div").first();
  await expect(tile).toHaveClass("stat-bad");
  expect(await tile.locator("dd").evaluate((node) => getComputedStyle(node).color)).not.toBe(
    await output
      .locator(".tool-stats > div")
      .nth(1)
      .locator("dd")
      .evaluate((node) => getComputedStyle(node).color)
  );
  const tiles = await output
    .locator(".tool-stats > div")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  const listWidth = await output.locator(".tool-stats").evaluate((node) => node.clientWidth);
  const lastRow = tiles.filter((box) => Math.round(box.top) === Math.round(tiles.at(-1).top));
  expect(lastRow.length > 1 || Math.round(lastRow[0].width) >= listWidth - 2).toBe(true);
  await context.close();
});

for (const answer of [
  { status: 200, json: { url: "https://shop.example/", finalUrl: "https://shop.example/", status: 200, headers: {} } },
  { status: 429, json: { error: "That site has had its live checks for this hour. Try again later." } }
]) {
  test(`on a phone a live tool brings its result panel, heading first, into view and announces its outcome, with focus left on Check (answer ${answer.status})`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, TOUCH(390, 740));
    await page.route("**/api/tools/live", (route) => route.fulfill(answer));
    for (const slug of ["http-header-checker", "redirect-checker"]) {
      await page.goto(`/tools/${slug}`);
      await page.getByLabel("Page URL").fill("https://shop.example/");
      await page.getByRole("button", { name: "Check", exact: true }).click();
      const status = page.locator("[data-tool-output] .tool-status");
      await expect(status).not.toHaveText(/Checking|Ready/);
      const said = (await status.textContent()).trim();
      await expect(page.locator("[data-tool-live]")).toHaveText(new RegExp(`^${said}\\.`));
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeFocused();
      await expect(status).toBeInViewport();
      const { y: top } = await page.locator("#tool-output-title").boundingBox();
      const header = await page.locator(".site-header").boundingBox();
      expect(top).toBeGreaterThanOrEqual(header.y + header.height - 1);
      expect(top).toBeLessThanOrEqual(header.y + header.height + 72);
    }
    await context.close();
  });
}

test("the open phone menu is a modal dialog named Menu that keeps focus inside and closes on Escape", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/pricing");
  const button = page.locator("[data-site-menu]");
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Menu" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.locator("#site-nav")).toBeVisible();
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  expect(await page.locator("main").evaluate((node) => node.closest("[inert]") !== null)).toBe(true);
  for (let step = 0; step < 30; step += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await page.locator("main").evaluate((node) => node.closest("[inert]") === null)).toBe(true);
  await context.close();
});
