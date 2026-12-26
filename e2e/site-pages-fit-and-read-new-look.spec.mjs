import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const open = async (page, path, width, height = 900) => {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=new`);
};

test("every link in the header menus can be reached on a short desktop window", async ({ page }) => {
  for (const [width, height] of [
    [961, 650],
    [1024, 650],
    [1100, 650],
    [1024, 360]
  ]) {
    await open(page, "/pricing", width, height);
    for (const name of ["Product", "Use cases"]) {
      const trigger = page.getByRole("button", { name });
      await trigger.click();
      const links = page.locator(".site-nav-group[data-open] .site-nav-menu a");
      for (const link of await links.all()) {
        await link.scrollIntoViewIfNeeded();
        await expect(link, `${name} at ${width}x${height}`).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => window.scrollY), "the page itself stays put").toBe(0);
      await trigger.click();
    }
  }
});

test("the hero picture's header and rows run to the card's edge", async ({ page }) => {
  for (const [path, width] of [
    ["/security", 1440],
    ["/security", 1024],
    ["/security", 820],
    ["/accessibility", 820]
  ]) {
    await open(page, path, width);
    const gap = await page.locator(".hero-art .art-card").evaluate((card) => {
      const edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
      return edge - card.querySelector(".art-head").getBoundingClientRect().right;
    });
    expect(Math.abs(gap), `${path} at ${width}`).toBeLessThan(1);
  }
});

test("each feature card picture keeps even margins around what it shows", async ({ page }) => {
  await open(page, "/features", 1440);
  const images = await page.locator("main .feature-list img").all();
  expect(images.length).toBe(4);
  for (const image of images) {
    await image.scrollIntoViewIfNeeded();
    const margins = await image.evaluate(async (node) => {
      await node.decode();
      const canvas = document.createElement("canvas");
      const { naturalWidth: width, naturalHeight: height } = node;
      Object.assign(canvas, { width, height });
      const context = canvas.getContext("2d");
      context.drawImage(node, 0, 0);
      const { data } = context.getImageData(0, 0, width, height);
      let [left, top, right, bottom] = [width, height, 0, 0];
      for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4;
          if (Math.min(data[i], data[i + 1], data[i + 2]) > 244) continue;
          [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
        }
      return { left, top, right: width - 1 - right, bottom: height - 1 - bottom };
    });
    const name = await image.getAttribute("src");
    for (const margin of Object.values(margins)) {
      expect(margin, `${name} ${JSON.stringify(margins)}`).toBeGreaterThanOrEqual(24);
      expect(margin, `${name} ${JSON.stringify(margins)}`).toBeLessThanOrEqual(100);
    }
    expect(Math.abs(margins.top - margins.bottom), name).toBeLessThanOrEqual(12);
    expect(Math.abs(margins.left - margins.right), name).toBeLessThanOrEqual(12);
  }
});

test("a narrow phone gets product screenshots it can read", async ({ page }) => {
  for (const slug of ["ai-answer-tracking", "fix-pack", "autopilot", "link-outreach"]) {
    await open(page, `/features/${slug}`, 320, 700);
    const shot = page.locator("main .feature-shot img");
    const seen = await shot.evaluate(async (node) => {
      await node.decode();
      return { src: node.currentSrc, scale: node.getBoundingClientRect().width / (node.naturalWidth / 2) };
    });
    expect(seen.src, slug).toContain(`${slug}-small.webp`);
    expect(seen.scale, `${slug} draws its 13px text at 11px or more`).toBeGreaterThan(0.85);
  }
});

test("an example result with one value uses the whole row on a phone", async ({ page }) => {
  for (const width of [320, 390]) {
    await open(page, "/ai-answer-readiness", width);
    const shares = await page
      .locator(".check-example td[data-head]")
      .evaluateAll((cells) =>
        cells.map((cell) => cell.getBoundingClientRect().width / cell.parentElement.getBoundingClientRect().width)
      );
    expect(shares.length).toBeGreaterThan(0);
    for (const share of shares) expect(share, `at ${width}`).toBeGreaterThan(0.8);
  }
});

test("the case study's three score cards put the problem count on its own line", async ({ page }) => {
  for (const width of [320, 1024, 1440]) {
    await open(page, "/proof", width);
    const counts = await page.locator(".score-steps .score-count").evaluateAll((nodes) =>
      nodes.map((node) => ({
        lines: node.getClientRects().length,
        offset: node.getBoundingClientRect().top - node.closest("article").getBoundingClientRect().top,
        line: node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
        alone: node.getBoundingClientRect().left - node.parentElement.getBoundingClientRect().left
      }))
    );
    expect(counts.length, `at ${width}`).toBe(3);
    for (const count of counts) {
      expect(count.line, `at ${width}`).toBeLessThan(1.5);
      expect(Math.abs(count.alone), `at ${width}`).toBeLessThan(1);
      expect(Math.abs(count.offset - counts[0].offset), `at ${width}`).toBeLessThan(1);
    }
  }
});

test("a button whose label wraps keeps room above and below it", async ({ page }) => {
  for (const [path, name] of [
    ["/pricing", "Start with a free audit"],
    ["/agencies", "Get one client site fixed free"]
  ]) {
    await open(page, path, 320);
    const room = await page
      .locator("main a.btn:visible", { hasText: name })
      .first()
      .evaluate((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const text = range.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return Math.min(text.top - box.top, box.bottom - text.bottom);
      });
    expect(room, path).toBeGreaterThanOrEqual(6);
  }
});

test("the closing band's headline keeps to two lines on a narrow desktop", async ({ page }) => {
  for (const path of [
    "/pricing",
    "/ai-answer-readiness",
    "/wordpress-seo-audit",
    "/small-business-seo-audit",
    "/rendered-vs-static-seo-audit"
  ]) {
    await open(page, path, 1024);
    const lines = await page
      .locator(".site-cta h2")
      .evaluate((title) => title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight));
    expect(Math.round(lines), path).toBeLessThanOrEqual(2);
  }
});

test("the new home is white behind the page from the first paint", async ({ browser, baseURL }) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ baseURL, javaScriptEnabled });
    const page = await context.newPage();
    await page.goto("/?look=new");
    await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await context.close();
  }
});

test("the chat's fields have borders that stand out at three to one", async ({ page }) => {
  await open(page, "/support", 1440);
  await page.locator("#sfk-chat .sfk-chat-toggle").dispatchEvent("click");
  const fields = page.locator("#sfk-chat :is(textarea, input:not([tabindex='-1']))");
  await expect(fields.first()).toBeVisible();
  const ratios = await fields.evaluateAll((nodes) =>
    nodes.map((node) => {
      const light = (color) => {
        const [r, g, b] = color.match(/\d+/g).map((part) => {
          const value = part / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(node);
      return (light(style.backgroundColor) + 0.05) / (light(style.borderTopColor) + 0.05);
    })
  );
  expect(ratios.length).toBeGreaterThan(0);
  for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(3);
});
