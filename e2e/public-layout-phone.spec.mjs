import { expect, test } from "./fixtures.mjs";

test.beforeEach(({ isMobile }) => {
  test.skip(Boolean(isMobile), "each test sets its own screen widths");
});

const open = async (page, path, width, height = 844) => {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=new`);
  await page.evaluate(() => document.fonts.ready);
};

const lineCount = (locator) =>
  locator.evaluate((node) =>
    Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
  );

test("phones get feature card pictures whose text is large enough to read", async ({ page }) => {
  for (const width of [320, 390]) {
    await open(page, "/features", width);
    for (const image of await page.locator("main .feature-list img").all()) {
      await image.scrollIntoViewIfNeeded();
      const shown = await image.evaluate(async (node) => {
        await node.decode();
        return { src: node.currentSrc, scale: node.clientWidth / 280 };
      });
      expect(shown.src, `at ${width}`).toMatch(/-card-phone\.webp$/);
      expect(shown.scale, `${shown.src} at ${width}`).toBeGreaterThan(0.8);
    }
  }
});

test("the first feature card picture loads at once and the rest wait", async ({ page }) => {
  await open(page, "/features", 390);
  const images = page.locator("main .feature-list img");
  await expect(images.first()).toHaveAttribute("fetchpriority", "high");
  await expect(images.first()).not.toHaveAttribute("loading", "lazy");
  for (let index = 1; index < 4; index += 1) await expect(images.nth(index)).toHaveAttribute("loading", "lazy");
});

test("the Autopilot card ends on a whole before-and-after comparison", async ({ page }) => {
  for (const width of [390, 1440]) {
    await open(page, "/features", width);
    const image = page.locator('main .feature-list img[src*="autopilot"]');
    await image.scrollIntoViewIfNeeded();
    const lines = await image.evaluate(async (node) => {
      await node.decode();
      const { naturalWidth: w, naturalHeight: h } = node;
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const context = canvas.getContext("2d");
      context.drawImage(node, 0, 0);
      const { data } = context.getImageData(0, 0, w, h);
      let count = 0;
      let inText = false;
      for (let y = 0; y < h; y += 1) {
        let ink = 0;
        for (let x = 0; x < w; x += 1) if (data[(y * w + x) * 4] < 244) ink += 1;
        if (ink > w * 0.75) count = 0;
        const text = ink > 0 && ink <= w * 0.75;
        if (text && !inText) count += 1;
        inText = text;
      }
      return count;
    });
    expect(lines, `text lines under the last rule at ${width}: title, Now and New`).toBeGreaterThanOrEqual(3 + 1);
  }
});

test("opening the phone menu by pointer lets Tab walk it from the top down", async ({ page }) => {
  for (const path of ["/", "/docs"]) {
    await open(page, path, 390);
    if (path === "/") await page.locator("#site-nav[data-keys]").waitFor({ state: "attached" });
    await page.locator("[data-site-menu]").click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
    await expect(page.locator("[data-site-menu]")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("#site-nav .nav-signup, #site-nav > a").first(), path).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Product" }), path).toBeFocused();
  }
});

test("the case study panel keeps its text off the edge on phones", async ({ page }) => {
  for (const width of [320, 390]) {
    await open(page, "/", width);
    const panel = page.locator(".home-proof");
    await panel.scrollIntoViewIfNeeded();
    const padding = await panel.evaluate((node) => parseFloat(getComputedStyle(node).paddingLeft));
    expect(padding, `at ${width}`).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("the integration picture never breaks a product name", async ({ page }) => {
  for (const path of ["/integrations", "/integrations/microsoft-clarity"]) {
    for (const width of [320, 390, 1024, 1440]) {
      await open(page, path, width);
      const tiles = await page.locator(".art-connect .art-tile").evaluateAll((nodes) =>
        nodes.map((node) => ({
          name: node.textContent,
          height: node.getBoundingClientRect().height,
          fits: node.getBoundingClientRect().right <= node.closest(".art-card").getBoundingClientRect().right
        }))
      );
      expect(tiles.length).toBeGreaterThan(1);
      for (const tile of tiles) {
        expect(tile.height, `${tile.name} on ${path} at ${width}`).toBeLessThan(48);
        expect(tile.fits, `${tile.name} on ${path} at ${width}`).toBe(true);
      }
    }
  }
});

test("the not found page keeps its card title and buttons on one line each at 1024px", async ({ page }) => {
  await open(page, "/no-such-page-xyz", 1024);
  const title = await page.locator(".result-bar span").evaluate((node) => node.getClientRects()[0].height);
  expect(title).toBeLessThan(24);
  const tops = await page
    .locator(".lost .links .btn")
    .evaluateAll((nodes) => [...new Set(nodes.map((node) => Math.round(node.getBoundingClientRect().top)))]);
  expect(tops).toHaveLength(1);
});

test("the newest changelog week reads as one card with room around its text", async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await open(page, "/changelog", width);
    const week = page.locator("main .changelog-week[data-band]");
    const shape = await week.evaluate((node) => {
      const list = node.querySelector(".week-top");
      const fold = node.querySelector("details.fold");
      const summary = fold.querySelector("summary");
      return {
        padding: parseFloat(getComputedStyle(list).paddingTop),
        gap: fold.getBoundingClientRect().top - list.getBoundingClientRect().bottom,
        marker: getComputedStyle(summary).display
      };
    });
    expect(shape.padding, `at ${width}`).toBeGreaterThanOrEqual(12);
    expect(Math.abs(shape.gap), `at ${width}`).toBeLessThan(1);
    expect(shape.marker, "the plus sign stays beside the label").toBe("flex");
  }
});

test("a template preview gives each check the full row on a narrow phone", async ({ page }) => {
  await open(page, "/templates/technical-seo-checklist", 320);
  const cells = page.locator("main .csv-table tbody tr").first().locator("td:visible");
  const table = await page.locator("main .csv-table").boundingBox();
  for (const cell of await cells.all()) {
    expect((await cell.boundingBox()).width).toBeGreaterThan(table.width * 0.9);
    await expect(cell).toHaveAttribute("data-head", /\w/);
  }
});

test("the agencies form button never leaves one word on a line of its own", async ({ page }) => {
  await open(page, "/agencies", 320);
  const lines = await page.locator(".free-fix-form button[type=submit]").evaluate((button) => {
    const text = button.firstChild;
    const rows = new Map();
    for (const match of text.textContent.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, match.index);
      range.setEnd(text, match.index + match[0].length);
      const top = Math.round(range.getBoundingClientRect().top);
      rows.set(top, (rows.get(top) || 0) + 1);
    }
    return [...rows.values()];
  });
  expect(Math.min(...lines)).toBeGreaterThan(1);
});

test("long page headlines stay short", async ({ page }) => {
  for (const path of ["/agencies", "/wordpress-seo-audit", "/webflow-seo-audit", "/rendered-vs-static-seo-audit"]) {
    for (const [width, most] of [
      [320, 4],
      [390, 4],
      [1024, path === "/agencies" ? 4 : 3],
      [1180, 3],
      [1440, 3]
    ]) {
      await open(page, path, width, 900);
      expect(await lineCount(page.locator("main h1")), `${path} at ${width}`).toBeLessThanOrEqual(most);
    }
  }
});

test("a stacked hero picture fills the column at 1024px", async ({ page }) => {
  for (const path of ["/shopify-seo-audit", "/rendered-vs-static-seo-audit", "/ai-answer-readiness"]) {
    await open(page, path, 1024, 900);
    const [art, text] = await Promise.all([
      page.locator("main .hero-art").boundingBox(),
      page.locator("main .has-art > .hero-text").boundingBox()
    ]);
    expect(Math.abs(art.width - text.width), path).toBeLessThan(2);
  }
});
