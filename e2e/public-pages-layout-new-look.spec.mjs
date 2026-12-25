import { expect, test } from "./fixtures.mjs";

const TOUCH = (width, height = 900) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });
const DESK = (width, height = 900) => ({ viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

const lineCount = (locator) =>
  locator.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].filter((rect) => rect.width > 1).map((rect) => Math.round(rect.top)))
      .size;
  });

const holdScript = async (page, pattern) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return release;
};

test("on a phone the API reference folds its endpoint list into a closed menu above the reference", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390, 844));
  await page.goto("/docs/api");
  const nav = page.getByRole("navigation", { name: "API sections" });
  const menu = nav.locator("details.api-jump");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(menu.locator("> summary")).toHaveText(/All endpoints/);
  expect((await nav.boundingBox()).height).toBeLessThan(80);
  await expect(page.getByRole("heading", { name: "Start here", level: 2 })).toBeInViewport();

  await menu.locator("> summary").click();
  await expect(menu).toHaveAttribute("open", "");
  const filter = nav.locator(".list-filter");
  await expect(filter).toHaveClass(/is-wired/);
  await filter.getByRole("searchbox", { name: "Find an endpoint" }).fill("/v1/audits/{audit_id}/issues");
  const shown = nav.locator("li[data-filter-item]:not([hidden])");
  await expect(shown).toHaveCount(1);
  await expect(shown).toBeVisible();
  const link = shown.locator("a");
  const target = await link.getAttribute("href");
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  await expect(page.locator(`${target} h3`)).toBeInViewport();
  await context.close();
});

test("on a wide screen the API reference keeps its endpoint list open beside the page, with no fold toggle", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1280));
  await page.goto("/docs/api");
  const nav = page.getByRole("navigation", { name: "API sections" });
  await expect(nav.locator("details.api-jump > summary")).toBeHidden();
  await expect(nav.getByRole("searchbox", { name: "Find an endpoint" })).toBeVisible();
  await expect(nav.locator("details[data-group='tag-audits'] > summary")).toBeVisible();
  const [side, body] = await Promise.all([nav.boundingBox(), page.locator(".side-body").boundingBox()]);
  expect(side.x + side.width).toBeLessThanOrEqual(body.x);
  await context.close();
});

test("a link to the home sign-up form never scrolls to the old page's form before the new home lands @old-look", async ({
  page
}) => {
  const release = await holdScript(page, /\/assets\/NewHomePage-[^/]*\.js$/);
  await page.goto("/pricing?look=new");
  await page.goto("/#get-started", { waitUntil: "load" });
  await expect(page.locator("html")).toHaveAttribute("data-boot", "new");
  await expect(page.locator("#root > .landing")).toHaveCSS("display", "none");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  release();
  await expect(page.locator(".nh #final-title")).toBeInViewport();
  await expect(page.locator(".nh #email")).toBeFocused();
});

test("every line of the home crawl demo keeps readable contrast through its whole loop", async ({ page }) => {
  await page.clock.install();
  await page.goto("/?look=new");
  const demo = page.locator(".nh .crawl-demo");
  await demo.scrollIntoViewIfNeeded();
  await page.clock.pauseAt(Date.now() + 5_000);
  const lowContrast = () =>
    demo.evaluate((root) => {
      const rgba = (value) => {
        const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number);
        return { r, g, b, a };
      };
      const over = (top, under) => ({
        r: top.r * top.a + under.r * (1 - top.a),
        g: top.g * top.a + under.g * (1 - top.a),
        b: top.b * top.a + under.b * (1 - top.a),
        a: 1
      });
      const luminance = ({ r, g, b }) => {
        const channel = (value) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const backdrop = (node) => {
        const layers = [];
        for (let at = node; at; at = at.parentElement) {
          const fill = rgba(getComputedStyle(at).backgroundColor);
          if (fill.a > 0) layers.push(fill);
          if (fill.a >= 1) break;
        }
        return layers.reduceRight((under, layer) => over(layer, under), { r: 255, g: 255, b: 255, a: 1 });
      };
      const failing = [];
      for (const node of root.querySelectorAll("*")) {
        if (![...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim())) continue;
        if (node.closest(".sr-only") || !node.checkVisibility({ visibilityProperty: true })) continue;
        let opacity = 1;
        for (let at = node; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
        if (opacity === 0) continue;
        const style = getComputedStyle(node);
        const under = backdrop(node);
        const ink = over({ ...rgba(style.color), a: rgba(style.color).a * opacity }, under);
        const [light, dark] = [luminance(ink), luminance(under)].sort((a, b) => b - a);
        const ratio = (light + 0.05) / (dark + 0.05);
        const size = parseFloat(style.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5))
          failing.push(`${node.textContent.trim().slice(0, 30)} ${ratio.toFixed(2)}:1 at opacity ${opacity}`);
      }
      return failing;
    });
  for (const stage of ["open", "shipped", "done"]) {
    for (let ran = 0; ran < 9_400 && (await demo.getAttribute("data-stage")) !== stage; ran += 100) {
      await page.clock.runFor(100);
    }
    await expect(demo).toHaveAttribute("data-stage", stage);
    await page.waitForTimeout(900);
    expect(await lowContrast(), stage).toEqual([]);
  }
});

test("in both looks the header link to the current page reads darker than the links beside it", async ({
  browser,
  baseURL
}) => {
  for (const look of ["old", "new"]) {
    const context = await browser.newContext({ baseURL, ...DESK(1440) });
    const page = await context.newPage();
    await page.goto(`/pricing?look=${look}`);
    const nav = page.getByRole("navigation", { name: "Main" });
    const current = nav.locator('a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText("Pricing");
    const [mine, other] = await Promise.all([
      current.evaluate((node) => getComputedStyle(node).color),
      nav.getByRole("link", { name: "Free tools" }).evaluate((node) => getComputedStyle(node).color)
    ]);
    expect(mine, look).not.toBe(other);
    await context.close();
  }
});

for (const width of [390, 1440]) {
  test(`at ${width}px legal and support pages start their heading where every other page does`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, width < 500 ? TOUCH(width) : DESK(width));
    const top = async (path) => {
      await page.goto(path);
      return Math.round((await page.locator("main h1").first().boundingBox()).y);
    };
    const expected = await top("/pricing");
    for (const path of ["/privacy", "/terms", "/dpa", "/support", "/about"])
      expect(await top(path), path).toBe(expected);
    await context.close();
  });
}

test("the label above each heading reads as one pattern: 14px semibold, with links in the accent colour", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/pricing");
  const accent = await page
    .locator("main .eyebrow")
    .first()
    .evaluate((node) => getComputedStyle(node).color);
  for (const path of [
    "/integrations/github",
    "/glossary/canonical-tag",
    "/issues/core-web-vitals",
    "/docs/first-audit"
  ]) {
    await page.goto(path);
    const label = page.locator("main :is(.hero-crumb, .hero .growth-crumbs)").first();
    await expect(label, path).toHaveCSS("font-size", "14px");
    await expect(label, path).toHaveCSS("font-weight", "600");
    await expect(label.locator("a").first(), path).toHaveCSS("color", accent);
  }
  await context.close();
});

test("on a phone the template page stacks its download buttons full width", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/templates/technical-seo-checklist");
  const buttons = page.locator("main .growth-actions .btn");
  await expect(buttons).toHaveCount(2);
  const [first, second] = await Promise.all([buttons.nth(0).boundingBox(), buttons.nth(1).boundingBox()]);
  const content = await page.locator("main h1").boundingBox();
  expect(Math.round(first.width)).toBe(Math.round(content.width));
  expect(Math.round(second.width)).toBe(Math.round(content.width));
  expect(second.y).toBeGreaterThan(first.y + first.height - 1);
  await context.close();
});

test("the help center search field has the same white fill as the other search fields", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/glossary");
  const fill = await page
    .locator("main input[type=search]")
    .first()
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  await page.goto("/docs");
  await expect(page.locator("main .help-search input")).toHaveCSS("background-color", fill);
  await context.close();
});

test("the press kit frames each logo with room around it and shows the product image at full tile size", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/press");
  const tiles = await page.locator("main .brand-previews img").evaluateAll((images) =>
    images.map((image) => {
      const style = getComputedStyle(image);
      const box = image.getBoundingClientRect();
      return {
        src: image.getAttribute("src"),
        padX: parseFloat(style.paddingLeft),
        padY: parseFloat(style.paddingTop),
        height: box.height
      };
    })
  );
  expect(tiles).toHaveLength(6);
  for (const tile of tiles.filter(({ src }) => !src.endsWith("/og-image.png"))) {
    expect(tile.padX, tile.src).toBeGreaterThanOrEqual(24);
    expect(tile.padY, tile.src).toBeGreaterThanOrEqual(24);
  }
  const photo = tiles.find(({ src }) => src.endsWith("/og-image.png"));
  expect(photo.padX).toBe(0);
  expect(photo.height).toBeGreaterThan(150);
  await context.close();
});

test("on a 320px phone a comparison heading keeps the rival's name whole and the home demo keeps the site name on one line", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(320, 700));
  await page.goto("/vs/screaming-frog");
  const heading = page.locator("main h1");
  expect(await lineCount(heading)).toBeLessThanOrEqual(3);
  expect(
    await heading.evaluate((node) => {
      const range = document.createRange();
      const text = node.firstChild;
      const at = text.data.indexOf("Screaming Frog");
      range.setStart(text, at);
      range.setEnd(text, at + "Screaming Frog".length);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    })
  ).toBe(1);
  await page.goto("/");
  const host = page.locator(".nh .crawl-demo-host");
  await host.scrollIntoViewIfNeeded();
  expect(await lineCount(host)).toBe(1);
  await context.close();
});

test("at 1024px the home headline keeps to four lines and the demo's code lines do not wrap", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1024));
  await page.goto("/");
  await expect(page.locator(".nh h1")).toBeVisible();
  expect(await lineCount(page.locator(".nh h1"))).toBeLessThanOrEqual(4);
  for (const line of await page.locator(".nh .crawl-demo-fix ins").all()) expect(await lineCount(line)).toBe(1);
  await context.close();
});

test("on a phone the sample report and the API reference set body text at 14px or more", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  for (const path of ["/demo", "/docs/api"]) {
    await page.goto(path);
    const small = await page.locator("main").evaluate((main) =>
      [...main.querySelectorAll("p, td, th, dt, dd")]
        .filter((node) => !node.closest("pre, code, .demo-focal-steps, .side-title"))
        .filter((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim()))
        .filter((node) => parseFloat(getComputedStyle(node).fontSize) < 14)
        .map((node) => `${node.tagName} ${node.className} ${node.textContent.trim().slice(0, 30)}`)
    );
    expect(small, path).toEqual([]);
  }
  await context.close();
});
