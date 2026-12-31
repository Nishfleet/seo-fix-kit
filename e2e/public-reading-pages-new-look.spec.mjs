import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test.beforeEach(async ({ isMobile }) => {
  test.skip(isMobile, "each test sets its own width, so one project is enough");
});

const open = async (page, path, width) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${path}?look=new`);
  await page.waitForFunction(() => document.documentElement.classList.contains("nl-ready"));
  await expect
    .poll(() => page.evaluate(() => [...document.styleSheets].some((sheet) => sheet.href?.includes("new-look-site"))))
    .toBe(true);
};

const linesOf = (locator) => locator.evaluateAll((nodes) => nodes.map((node) => node.getClientRects().length));

test("searching the check list counts each area's matches and rules off the results once", async ({ page }) => {
  await open(page, "/checks", 1440);
  const area = page.locator("details.check-area").first();
  const count = area.locator(".group-count");
  const whole = await count.textContent();
  const total = await count.getAttribute("data-total");
  await page.locator("main .list-filter input").fill("redirect");
  const shown = page.locator("details.check-area:visible");
  for (const group of await shown.all()) {
    const matches = await group.locator("[data-filter-item]:visible").count();
    await expect(group.locator(".group-count")).toHaveText(
      `${matches} of ${await group.locator(".group-count").getAttribute("data-total")}`
    );
  }
  await expect(shown.first()).toHaveCSS("border-top-width", "0px");
  await expect(shown.nth(1)).toHaveCSS("border-top-width", "1px");
  await page.locator("main .list-filter input").fill("");
  await expect(count).toHaveText(whole);
  expect(whole).toBe(`${total} checks`);
});

test("a filled search field draws its clear cross in the page's ink, not the browser's blue", async ({ page }) => {
  for (const [path, field] of [
    ["/tools", "main .list-filter input"],
    ["/glossary", "main .list-filter input"],
    ["/docs", "main .help-search input"],
    ["/docs/api", "main .side-api input[type='search']"]
  ]) {
    await open(page, path, 1440);
    const input = page.locator(field);
    await input.fill("a");
    await expect
      .poll(async () => {
        const shot = (await input.screenshot()).toString("base64");
        return page.evaluate(async (data) => {
          const image = document.createElement("img");
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(image.width / 2, 0, image.width / 2, image.height).data;
          let bright = 0;
          for (let at = 0; at < pixels.length; at += 4)
            if (pixels[at + 2] - pixels[at] > 70 && pixels[at + 2] > pixels[at + 1]) bright += 1;
          return bright;
        }, shot);
      }, path)
      .toBe(0);
  }
});

test("the side list, the text and the page's own contents start on one top edge", async ({ page }) => {
  const spread = (selectors) =>
    page.evaluate(
      (list) => {
        const tops = list.map((selector) => document.querySelector(selector)?.getBoundingClientRect().top);
        return Math.max(...tops) - Math.min(...tops);
      },
      selectors.map((selector) => `main ${selector}`)
    );
  for (const width of [1024, 1440]) {
    await open(page, "/docs/first-audit", width);
    const columns = [".side-help .side-title", ".side-body .help-article li"];
    if (width === 1440) columns.push(".side-help + .side-body > .legal-toc p");
    await expect.poll(() => spread(columns), `help article at ${width}`).toBeLessThan(10);
  }
  await open(page, "/docs/api", 1440);
  await expect.poll(() => spread([".side-api .side-title", "#start h2"])).toBeLessThan(10);
});

test("the install commands each copy, and the repository name stays on one line", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const width of [320, 390, 1440]) {
    await open(page, "/agent-skills", width);
    const steps = page.locator("main .install-steps");
    await expect(steps.getByRole("button", { name: /^Copy / })).toHaveCount(3);
    await expect.poll(async () => (await linesOf(steps.locator(".keep-whole"))).join()).toBe("1,1");
    await expect
      .poll(() =>
        steps.evaluate((node) =>
          [...node.querySelectorAll("pre")].every(
            (pre) => pre.getBoundingClientRect().right <= node.getBoundingClientRect().right + 1
          )
        )
      )
      .toBe(true);
  }
  await page.getByRole("button", { name: "Copy the plugin commands" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "/plugin marketplace add Nishfleet/seo-fix-kit\n/plugin install seofixkit@seofixkit"
  );
});

test("a prompt's example address stays whole on the narrowest phone", async ({ page }) => {
  await open(page, "/ai-prompts", 320);
  const text = page.locator("main .prompt-list li > span").filter({ hasText: "https://example.com/pricing" }).first();
  await expect
    .poll(() =>
      text.evaluate((node) => {
        const at = node.textContent.indexOf("https://example.com/pricing");
        const range = document.createRange();
        range.setStart(node.firstChild, at);
        range.setEnd(node.firstChild, at + "https://example.com/pricing".length);
        return range.getClientRects().length;
      })
    )
    .toBe(1);
});

test("the raw HTML sample on phones shows every tag whole", async ({ page }) => {
  for (const width of [320, 390]) {
    await open(page, "/rendered-vs-static-seo-audit", width);
    await expect
      .poll(
        () => page.locator("main .split-raw pre").evaluate((node) => node.scrollWidth - node.clientWidth),
        `${width}px`
      )
      .toBeLessThanOrEqual(0);
  }
});

test("every feature card's picture starts its text close to the same left edge", async ({ page }) => {
  await open(page, "/features", 1440);
  const images = page.locator("main .feature-list img");
  await expect(images).toHaveCount(4);
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node) => (node.complete ? node.naturalWidth : 0))).toBeGreaterThan(0);
    const inset = await image.evaluate((node) => {
      const canvas = Object.assign(document.createElement("canvas"), {
        width: node.naturalWidth,
        height: node.naturalHeight
      });
      const context = canvas.getContext("2d");
      context.drawImage(node, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      for (let x = 0; x < width; x += 1)
        for (let y = 0; y < height; y += 1) {
          const at = (y * width + x) * 4;
          if (data[at] + data[at + 1] + data[at + 2] < 420) return x / width;
        }
      return 1;
    });
    expect(inset, await image.getAttribute("src")).toBeLessThan(0.12);
  }
});
