import { expect, test } from "./fixtures.mjs";

const SENTENCE_PAGES = [
  "/proof",
  "/best-seo-tools-for-agencies",
  "/rendered-vs-static-seo-audit",
  "/security",
  "/methodology",
  "/press",
  "/ai-answer-readiness",
  "/agent-skills",
  "/shopify-seo-audit",
  "/wordpress-seo-audit",
  "/webflow-seo-audit",
  "/features",
  "/vs/screaming-frog"
];
const SENTENCE_LINKS =
  "main :is(.check-list li:not(:has(> .check-sev)), .link-line, .skill-grid li > p:last-child, .pick-list + p, p.dot-links + p, td[data-label='Starting price'], .feature-see) > a:not(.btn)";

async function open(page, path, width, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}?look=new`);
}

test("a link inside a sentence leaves the lines evenly spaced and is still 24px tall", async ({ page, isMobile }) => {
  test.slow();
  for (const width of isMobile ? [320, 390, 820] : [1024, 1440]) {
    for (const path of SENTENCE_PAGES) {
      await open(page, path, width);
      const bad = await page.locator(SENTENCE_LINKS).evaluateAll((links) =>
        links
          .filter((link) => link.getBoundingClientRect().height)
          .map((link) => ({
            text: link.textContent.trim(),
            display: getComputedStyle(link).display,
            height: link.getClientRects()[0].height
          }))
          .filter((link) => link.display !== "inline" || link.height < 24)
      );
      expect(bad, `${path} at ${width}px`).toEqual([]);
    }
  }
});

test("a check in the catalogue stays a full touch row", async ({ page, isMobile }) => {
  test.skip(!isMobile, "touch sizes");
  await open(page, "/checks", 390);
  await page.locator("main .check-area > summary").first().click();
  const link = page.locator("main .check-list li > .check-sev + a").first();
  expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

test("the sample report keeps its About fold clear of the hero buttons", async ({ page, isMobile }) => {
  for (const width of isMobile ? [390, 820] : [1024, 1440]) {
    await open(page, "/demo", width);
    const buttons = await page.locator("main .demo-cta .btn").last().boundingBox();
    const fold = await page.locator("main .demo-lead-more").boundingBox();
    expect(fold.y - (buttons.y + buttons.height), `${width}px`).toBeGreaterThanOrEqual(16);
  }
});

test("a use case headline is not squeezed into a narrow column beside its picture", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop widths");
  for (const path of [
    "/wordpress-seo-audit",
    "/webflow-seo-audit",
    "/shopify-seo-audit",
    "/rendered-vs-static-seo-audit",
    "/ai-answer-readiness"
  ]) {
    for (const width of [1024, 1100, 1180, 1440]) {
      await open(page, path, width);
      const heading = await page.locator("main h1").boundingBox();
      expect(heading.width, `${path} at ${width}px`).toBeGreaterThanOrEqual(440);
    }
  }
});

test("the closing page check stays inside its panel on the narrowest phone", async ({ page }) => {
  for (const path of ["/tools", "/tools/meta-tags", "/blog", "/blog/soft-404-errors", "/issues/broken-links"]) {
    await open(page, path, 320);
    const outside = await page.locator("main .nl-end-form").evaluate((panel) => {
      const edge = panel.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(panel).paddingRight);
      return [...panel.querySelectorAll("input, button, a, label, p, h2")]
        .filter((node) => node.getBoundingClientRect().right > edge.right - pad + 1)
        .map((node) => node.tagName);
    });
    expect(outside, path).toEqual([]);
    const link = page.locator("main .nl-end-alt");
    if (await link.count()) await expect(link).toHaveCSS("display", "block");
  }
});

test("footer links read one to a line, or stand apart where a label has to wrap", async ({ page, isMobile }) => {
  for (const width of isMobile ? [320, 390, 820, 1024] : [961, 1024, 1440]) {
    await open(page, "/pricing", width);
    const links = await page.locator(".site-foot nav > a").evaluateAll((nodes) =>
      nodes.map((node) => {
        const text = document.createRange();
        text.selectNodeContents(node);
        const box = node.getBoundingClientRect();
        return {
          label: node.textContent,
          lines: new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size,
          air: box.height - text.getBoundingClientRect().height
        };
      })
    );
    const crowded = links.filter((link) => link.lines > 1 && (width > 760 || link.air < 10));
    expect(crowded, `${width}px`).toEqual([]);
  }
});

test("the chat's Send button looks like the site's primary button", async ({ page, isMobile }) => {
  test.skip(isMobile, "the panel's button is the same at every width");
  await page.goto("/pricing?look=new");
  await page.locator("#sfk-chat .sfk-chat-toggle").click();
  const send = page.locator("#sfk-chat .sfk-chat-send");
  await expect(send).toBeVisible();
  const primary = await page
    .locator("main .btn-primary")
    .first()
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  await expect(send).toHaveCSS("background-color", primary);
  expect((await send.boundingBox()).height).toBeGreaterThanOrEqual(44);
});
