import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.mjs";

const PHONE = { hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } };
const SMALL_PHONE = { hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 } };
const screen = (width) =>
  width <= 430
    ? { hasTouch: true, isMobile: true, viewport: { width, height: 800 } }
    : { viewport: { width, height: 900 } };

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const NAVY = "rgb(15, 27, 45)";
const INK = "rgb(26, 43, 66)";

const LIVE_TOOLS = [
  "/tools/redirect-checker",
  "/tools/http-header-checker",
  "/tools/indexability-checker",
  "/tools/ai-crawler-checker",
  "/tools/structured-data-validator",
  "/tools/core-web-vitals"
];

const FAMILY_PAGES = [
  "/tools",
  ...LIVE_TOOLS,
  "/issues",
  "/issues/broken-links",
  "/glossary",
  "/glossary/canonical-tag",
  "/vs",
  "/vs/screaming-frog",
  "/shopify-seo-audit",
  "/integrations",
  "/integrations/microsoft-clarity",
  "/templates",
  "/templates/technical-seo-checklist",
  "/docs",
  "/blog",
  "/changelog",
  "/about",
  "/press",
  "/security",
  "/accessibility",
  "/pricing",
  "/proof"
];

test("the score in a report picture reads as its focal figure, at 40px or more", async ({ browser, baseURL }) => {
  for (const options of [PHONE, screen(820), screen(1440)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    for (const path of ["/vs", "/vs/screaming-frog", "/proof"]) {
      await page.goto(path);
      const score = page.locator("main [data-hero-art] .art-score strong");
      await expect(score, path).toBeVisible();
      const size = await score.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      expect(size, `${path} at ${options.viewport.width}px`).toBeGreaterThanOrEqual(40);
    }
    await page.goto("/docs");
    expect(
      await page
        .locator("main [data-hero-art] .art-title")
        .evaluate((node) => parseFloat(getComputedStyle(node).fontSize))
    ).toBe(17);
    await context.close();
  }
});

test("on a phone the pricing page shows a sign-up button in the first screen, with the picture after the plans", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, PHONE);
  await page.goto("/pricing");
  const signUp = page.locator("main .plans").getByRole("link", { name: /Audit your site free/ });
  await expect(signUp).toBeVisible();
  const box = await signUp.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(800);
  const order = await page.evaluate(() => ({
    plans: document.querySelector("main .plans").getBoundingClientRect().bottom,
    art: document.querySelector("main [data-hero-art]").getBoundingClientRect().top
  }));
  expect(order.art).toBeGreaterThanOrEqual(order.plans);
  await context.close();
  const wide = await newLook(browser, baseURL, screen(1440));
  await wide.page.goto("/pricing");
  const beside = await wide.page.evaluate(() => ({
    h1: document.querySelector("main h1").getBoundingClientRect(),
    art: document.querySelector("main [data-hero-art]").getBoundingClientRect()
  }));
  expect(beside.art.left).toBeGreaterThan(beside.h1.right - 1);
  await wide.context.close();
});

const clippedIn = (page) =>
  page.locator("main [data-hero-art]").evaluate((art) =>
    [...art.querySelectorAll("*")]
      .filter((node) => node.getClientRects().length && node.textContent.trim())
      .filter((node) => {
        const style = getComputedStyle(node);
        if (style.textOverflow === "ellipsis" && node.scrollWidth > node.clientWidth + 1) return true;
        if (style.webkitLineClamp !== "none" && style.webkitLineClamp && node.scrollHeight > node.clientHeight + 1)
          return true;
        return style.overflow !== "visible" && node.scrollWidth > node.clientWidth + 1;
      })
      .map((node) => `${node.localName}.${node.className} "${node.textContent.trim().slice(0, 30)}"`)
  );

test("tool and template pictures show every value whole, from 320px to 1440px", async ({ browser, baseURL }) => {
  for (const width of [320, 390, 1024, 1440]) {
    const { context, page } = await newLook(browser, baseURL, screen(width));
    for (const path of [...LIVE_TOOLS, "/tools", "/templates", "/templates/technical-seo-checklist"]) {
      await page.goto(path);
      expect(await clippedIn(page), `${path} at ${width}px`).toEqual([]);
    }
    await context.close();
  }
});

test("on phones a tool picture keeps its verdict and the example note, not just a one-line status", async ({
  browser,
  baseURL
}) => {
  for (const options of [SMALL_PHONE, PHONE]) {
    const { context, page } = await newLook(browser, baseURL, options);
    for (const path of LIVE_TOOLS) {
      await page.goto(path);
      const art = page.locator("main [data-hero-art]");
      await expect(art.locator(":is(.tool-notes > li, .verdict)").first(), path).toBeVisible();
      await expect(art.locator(".art-note"), path).toHaveText(/^Example/);
      await expect(art.locator(".art-note"), path).toBeVisible();
      const height = (await art.boundingBox()).height;
      expect(height, path).toBeGreaterThan(150);
      expect(height, path).toBeLessThanOrEqual(options.viewport.height * 0.4);
    }
    await context.close();
  }
});

test("on phones every picture marked as an example keeps its example note in view", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, PHONE);
  for (const path of FAMILY_PAGES) {
    await page.goto(path);
    const note = page.locator("main [data-hero-art] .art-note");
    if (await note.count()) await expect(note, path).toBeVisible();
  }
  await context.close();
});

test("on phones a tally picture's visible rows add up to the total in its head", async ({ browser, baseURL }) => {
  for (const options of [SMALL_PHONE, PHONE, screen(1440)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    for (const path of ["/glossary", "/changelog"]) {
      await page.goto(path);
      const tally = await page.locator("main [data-hero-art]").evaluate((art) => ({
        total: Number(/\d+/.exec(art.querySelector(".art-head span").textContent)[0]),
        rows: [...art.querySelectorAll(".art-tally > li")]
          .filter((row) => row.getClientRects().length)
          .map((row) => Number(row.querySelector("b").textContent))
      }));
      expect(
        tally.rows.reduce((sum, count) => sum + count, 0),
        `${path} at ${options.viewport.width}px`
      ).toBe(tally.total);
    }
    await context.close();
  }
});

const navySurfaces = (page) =>
  page.evaluate((navy) => {
    const main = document.querySelector("main");
    const width = main.getBoundingClientRect().width;
    const found = [...main.querySelectorAll("*")].filter((node) => {
      if (node.closest("[data-hero-art]")) return false;
      const box = node.getBoundingClientRect();
      return getComputedStyle(node).backgroundColor === navy && box.width >= width * 0.6 && box.height > 120;
    });
    return found
      .filter((node) => !found.some((other) => other !== node && other.contains(node)))
      .map((node) => node.className || node.localName);
  }, NAVY);

test("a page shows at most one navy surface: a navy band is never followed by a navy closing", async ({
  browser,
  baseURL
}) => {
  for (const options of [PHONE, screen(1440)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    for (const path of [
      "/vs",
      "/vs/screaming-frog",
      "/vs/semrush-site-audit",
      "/proof",
      "/pricing",
      "/shopify-seo-audit",
      "/blog",
      "/tools"
    ]) {
      await page.goto(path);
      expect((await navySurfaces(page)).length, `${path} at ${options.viewport.width}px`).toBeLessThanOrEqual(1);
    }
    await context.close();
  }
});

test("the comparisons hub tints a short focused band, not its whole card list", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, screen(1440));
  await page.goto("/vs");
  const band = page.locator("main [data-band]");
  await expect(band).toHaveCount(1);
  const sizes = await band.evaluate((node) => ({
    band: node.getBoundingClientRect().height,
    page: document.documentElement.scrollHeight,
    inBand: node.querySelectorAll(".compare-blocks > li").length,
    all: document.querySelectorAll("main .compare-blocks > li").length
  }));
  expect(sizes.inBand).toBeLessThanOrEqual(3);
  expect(sizes.all).toBeGreaterThan(sizes.inBand);
  expect(sizes.band).toBeLessThan(sizes.page / 3);
  await context.close();
});

test("on a 320px phone the security headers break between words, never inside a value", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, SMALL_PHONE);
  await page.goto("/security");
  const breaks = await page.locator("main [data-hero-art] .art-code").evaluate((code) => {
    const charsOf = (root) => {
      const range = document.createRange();
      const chars = [];
      const walker = document.createTreeWalker(root, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const inName = Boolean(node.parentElement.closest("b"));
        for (let index = 0; index < node.data.length; index += 1) {
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width) chars.push({ char: node.data[index], top: Math.round(rect.top), inName });
        }
      }
      return chars;
    };
    const bad = [];
    for (const line of code.querySelectorAll(".art-line")) {
      if (!line.getClientRects().length) continue;
      const chars = charsOf(line);
      chars.forEach((item, index) => {
        if (!index || item.top === chars[index - 1].top) return;
        const before = chars[index - 1];
        const allowed = before.inName ? /[-:\s]/ : /\s/;
        if (!allowed.test(before.char)) bad.push(`${line.textContent.slice(0, 40)} breaks after "${before.char}"`);
      });
    }
    return bad;
  });
  expect(breaks).toEqual([]);
  await context.close();
});

test("family pictures pass axe, with no figure that carries the image role", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  for (const options of [PHONE, screen(1440)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    for (const path of FAMILY_PAGES) {
      await page.goto(path);
      expect(await page.locator("main figure[role='img']").count(), path).toBe(0);
      const { violations } = await new AxeBuilder({ page }).include("main [data-hero-art]").analyze();
      expect(
        violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(" ")}`),
        `${path} at ${options.viewport.width}px`
      ).toEqual([]);
    }
    await context.close();
  }
});

const HUBS = ["/tools", "/issues", "/vs", "/integrations", "/templates", "/blog", "/changelog"];

const headline = (page) =>
  page.evaluate(() => {
    const h1 = document.querySelector("main h1");
    const style = getComputedStyle(h1);
    const box = h1.getBoundingClientRect();
    const art = document.querySelector("main [data-hero-art]")?.getBoundingClientRect();
    return {
      size: parseFloat(style.fontSize),
      lines: Math.round(box.height / parseFloat(style.lineHeight)),
      right: box.right,
      artLeft: art ? art.left : Infinity
    };
  });

test("hub headlines hold to three lines beside the picture and step down to 32px on small phones", async ({
  browser,
  baseURL
}) => {
  for (const width of [1024, 1100, 1180, 1440]) {
    const { context, page } = await newLook(browser, baseURL, screen(width));
    for (const path of HUBS) {
      await page.goto(path);
      const head = await headline(page);
      expect(head.lines, `${path} at ${width}px`).toBeLessThanOrEqual(3);
      expect(head.right, `${path} at ${width}px`).toBeLessThanOrEqual(head.artLeft - 32);
    }
    await context.close();
  }
  const { context, page } = await newLook(browser, baseURL, SMALL_PHONE);
  for (const path of HUBS) {
    await page.goto(path);
    const head = await headline(page);
    expect(head.size, path).toBe(32);
    expect(head.lines, path).toBeLessThanOrEqual(4);
  }
  await context.close();
});

test("chip rows end on a row about as full as the others, from 320px to 1440px", async ({ browser, baseURL }) => {
  for (const width of [320, 390, 480, 600, 700, 820, 1024, 1180, 1440]) {
    const { context, page } = await newLook(browser, baseURL, screen(width));
    for (const [path, chips] of [
      ["/docs", "main .help-sections ul > li"],
      ["/integrations", "main .group-chips > button"]
    ]) {
      await page.goto(path);
      await expect(page.locator(chips).first()).toBeVisible();
      const rows = await page.locator(chips).evaluateAll((nodes) => {
        const counts = new Map();
        for (const node of nodes) {
          const top = Math.round(node.getBoundingClientRect().top);
          counts.set(top, (counts.get(top) || 0) + 1);
        }
        return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([, count]) => count);
      });
      const fullest = Math.max(...rows);
      if (fullest > 2)
        expect(rows.at(-1) * 2, `${path} at ${width}px: ${rows.join("+")}`).toBeGreaterThanOrEqual(fullest);
    }
    await context.close();
  }
});

test("legal pages and the methodology page set running text in the darker reading ink", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, screen(1440));
  for (const path of ["/privacy", "/terms", "/methodology"]) {
    await page.goto(path);
    const colors = await page
      .locator("main :is(.legal-body, .band) > p:not([class]), main :is(.legal-body, .band) > :is(ul, ol) > li")
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.getClientRects().length).map((node) => getComputedStyle(node).color)
      );
    expect(colors.length, path).toBeGreaterThan(5);
    expect(new Set(colors), path).toEqual(new Set([INK]));
  }
  await context.close();
});
