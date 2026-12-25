import { expect, test } from "./fixtures.mjs";

const TOUCH = (width, height = 900) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });
const DESK = (width, height = 900) => ({ viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("at 1440px the comparison hub sets each tool out as a card, three across, with body-size text in the body ink", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/vs");
  const cards = page.locator("main .compare-blocks > li");
  expect(await cards.count()).toBeGreaterThanOrEqual(10);
  const boxes = await cards.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
  expect(new Set(boxes.slice(0, 3).map((box) => Math.round(box.y))).size).toBe(1);
  expect(boxes[3].y).toBeGreaterThan(boxes[0].y + boxes[0].height - 1);
  const last = boxes.at(-1);
  if (boxes.length % 3 === 1) expect(last.width).toBeGreaterThan(boxes[0].width * 2.5);

  const first = cards.first();
  await expect(first.getByRole("heading", { level: 3 })).toHaveText("Ahrefs Free");
  await expect(first.locator("dt")).toHaveText(["Ahrefs Free is stronger at", "SEO Fix Kit is stronger at"]);
  await expect(first.getByRole("link", { name: "Full comparison" })).toHaveAttribute(
    "href",
    /\/vs\/ahrefs-webmaster-tools$/
  );
  const pick = first.locator("details.compare-pick");
  await expect(pick).not.toHaveAttribute("open", "");
  await pick.locator("summary").click();
  await expect(pick).toContainText("Use Ahrefs Free if you want a free monthly health check");

  const body = await page
    .locator("main .growth-section > p")
    .filter({ hasText: "best SEO tools for agencies" })
    .evaluate((node) => getComputedStyle(node));
  const text = await first
    .locator("dd")
    .first()
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return { size: style.fontSize, color: style.color };
    });
  expect(text.size).toBe("16px");
  expect(parseFloat(body.fontSize)).toBe(16);
  expect(text.color).toBe(body.color);
  await context.close();
});

for (const width of [1024, 1440]) {
  test(`at ${width}px the header ends on a filled Start free button that leaves the nav its room`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/pricing");
    const start = page.locator(".site-header .header-signup");
    await expect(start).toBeVisible();
    await expect(start).toHaveText("Start free");
    await expect(start).toHaveAttribute("href", /\/#get-started$/);
    const fill = await start.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(fill).not.toBe("rgb(255, 255, 255)");
    expect(fill).not.toBe("rgba(0, 0, 0, 0)");
    const row = await page.evaluate(() => {
      const box = (node) => node.getBoundingClientRect();
      const items = [...document.querySelectorAll(".site-nav > a:not(.nav-cta, .nav-signup), .site-nav-trigger")].map(
        box
      );
      const signIn = box(document.querySelector(".site-nav-sign-in"));
      const before = items.filter((item) => item.right <= signIn.left + 1);
      return {
        tops: new Set(items.map((item) => Math.round(item.top))).size,
        room: signIn.left - Math.max(...before.map((item) => item.right)),
        overlap: box(document.querySelector(".header-cta")).right > box(document.querySelector(".header-signup")).left
      };
    });
    expect(row.tops).toBe(1);
    expect(row.room).toBeGreaterThanOrEqual(24);
    expect(row.overlap).toBe(false);
    await context.close();
  });
}

test("the phone menu offers Start free as its one filled button, above Check a page", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390, 844));
  await page.goto("/pricing");
  await expect(page.locator(".site-header .header-signup")).toBeHidden();
  await page.locator("[data-site-menu]").click();
  const start = page.locator("#site-nav .nav-signup");
  await expect(start).toBeVisible();
  await expect(start).toHaveText("Start free");
  await expect(start).toHaveAttribute("href", /\/#get-started$/);
  const fills = await page.evaluate(() =>
    [".nav-signup", ".nav-cta"].map(
      (selector) => getComputedStyle(document.querySelector(`#site-nav ${selector}`)).backgroundColor
    )
  );
  expect(fills[0]).not.toBe(fills[1]);
  expect(fills[1]).toBe("rgb(255, 255, 255)");
  const [signUp, check] = await page
    .locator("#site-nav :is(.nav-signup, .nav-cta)")
    .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().top));
  expect(signUp).toBeLessThan(check);
  await context.close();
});

test("the home page header carries the same Start free button", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/");
  const start = page.locator(".site-header .header-signup");
  await expect(start).toBeVisible();
  await expect(start).toHaveAttribute("href", "/#get-started");
  await context.close();
});

test("at 1440px support puts the ways to reach us in a column beside the text, under the reference headline", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/support");
  const h1 = await page.locator("main h1").evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  expect(h1).toBe(40);
  const text = await page.getByRole("heading", { level: 2, name: "What to include" }).boundingBox();
  const contact = await page.locator("main .support-top").boundingBox();
  const main = await page.locator("main").boundingBox();
  expect(contact.x).toBeGreaterThan(text.x + 400);
  expect(contact.x + contact.width).toBeGreaterThan(main.x + main.width - 120);
  expect(contact.y).toBeLessThan(text.y);
  await page.getByRole("heading", { level: 2, name: "Ownership and deletion" }).scrollIntoViewIfNeeded();
  await expect(page.locator("main .support-mail")).toBeInViewport();
  await expect(page.locator(".support-closer")).toBeVisible();
  const closer = await page.locator(".support-closer").boundingBox();
  expect(closer.width).toBeGreaterThan(main.width * 0.8);
  await context.close();
});

test("on a phone support keeps one column with the contact card under the heading", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390, 844));
  await page.goto("/support");
  const h1 = await page.locator("main h1").boundingBox();
  const contact = await page.locator("main .support-contact").boundingBox();
  const text = await page.getByRole("heading", { level: 2, name: "What to include" }).boundingBox();
  expect(contact.y).toBeGreaterThan(h1.y + h1.height);
  expect(text.y).toBeGreaterThan(contact.y + contact.height);
  expect(Math.abs(contact.x - text.x)).toBeLessThan(2);
  await context.close();
});

test("on a phone the agency tools summary is one line per tool in a table that swipes sideways and says so", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390, 844));
  await page.goto("/best-seo-tools-for-agencies");
  const summary = page.locator("main .tool-summary");
  expect((await summary.boundingBox()).height).toBeLessThan(560);
  await expect(summary.locator(".tool-table-cue")).toBeVisible();
  await expect(summary.locator(".tool-table-cue")).toContainText("Swipe");
  const rows = summary.locator("tbody tr");
  await expect(rows).toHaveCount(7);
  const heights = await rows.evaluateAll((items) => items.map((row) => row.getBoundingClientRect().height));
  expect(Math.max(...heights)).toBeLessThan(56);
  const scroller = summary.locator(".tool-table-scroll");
  const sizes = await scroller.evaluate((node) => ({ scroll: node.scrollWidth, client: node.clientWidth }));
  expect(sizes.scroll).toBeGreaterThan(sizes.client);
  await expect(scroller).toHaveAttribute("tabindex", "0");
  const name = rows.first().locator("th");
  const before = (await name.boundingBox()).x;
  await scroller.evaluate((node) => (node.scrollLeft = 200));
  expect(Math.abs((await name.boundingBox()).x - before)).toBeLessThan(2);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(rows.first().locator("td").last()).toContainText("pricing page");
  await context.close();
});

for (const width of [390, 1440]) {
  test(`at ${width}px the agency tools jump row marks the section in view`, async ({ browser, baseURL }) => {
    const { context, page } = await newLook(browser, baseURL, width < 500 ? TOUCH(width, 844) : DESK(width, 844));
    await page.goto("/best-seo-tools-for-agencies");
    const nav = page.getByRole("navigation", { name: "Tools on this list" });
    await nav.getByRole("link", { name: "SE Ranking" }).click();
    await expect(page).toHaveURL(/#se-ranking$/);
    const current = nav.locator("a[aria-current='true']");
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText("SE Ranking");
    await expect(current).toBeInViewport();
    const styles = await nav
      .locator("a")
      .evaluateAll((links) =>
        links
          .filter((link) => link.textContent === "SE Ranking" || link.textContent === "Ahrefs")
          .map((link) => getComputedStyle(link).backgroundColor)
      );
    expect(styles[0]).not.toBe(styles[1]);
    await page.getByRole("heading", { level: 2, name: "Semrush" }).evaluate((node) => node.scrollIntoView());
    await expect(current).toHaveText("Semrush");
    await context.close();
  });
}

test("on a phone the latest blog post is featured and sits right under the hero's rule", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390, 844));
  await page.goto("/blog");
  const featured = page.locator("main .post-row").first();
  const second = page.locator("main .post-row").nth(1);
  const look = await featured.evaluate((row) => {
    const style = getComputedStyle(row);
    return {
      label: getComputedStyle(row, "::before").content,
      border: style.borderTopWidth,
      read: getComputedStyle(row.querySelector(".post-read")).display
    };
  });
  expect(look.label).toBe('"Latest"');
  expect(look.border).toBe("1px");
  expect(look.read).not.toBe("none");
  await expect(featured.locator(".post-read")).toHaveText(/^\d+ min read$/);
  const size = (row) => row.locator("> a").evaluate((link) => parseFloat(getComputedStyle(link).fontSize));
  expect(await size(featured)).toBeGreaterThan(await size(second));
  const gap = await featured.evaluate((row) => {
    const band = row.closest("section").getBoundingClientRect();
    return row.getBoundingClientRect().top - band.top;
  });
  expect(gap).toBeLessThanOrEqual(32);
  await context.close();
});

test("with JavaScript off the integrations page leaves no blank band where the filter would be", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, { ...TOUCH(390, 900), javaScriptEnabled: false });
  await page.goto("/integrations");
  await expect(page.locator("main .list-tools")).toBeHidden();
  const hero = await page.locator("main .hero").boundingBox();
  const heading = await page.locator("main .growth-section h2").first().boundingBox();
  expect(heading.y - (hero.y + hero.height)).toBeLessThan(100);
  await context.close();
});
