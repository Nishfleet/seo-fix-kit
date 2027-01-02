import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "the widths are set here, so one project is enough");

const openNewLook = async (page, path, width) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(`${path}?look=new`);
};

test("every bullet of the privacy policy is one colour and the sentence after a nested list has its own space", async ({
  page
}) => {
  for (const width of [390, 1440]) {
    await openNewLook(page, "/privacy", width);
    const colours = await page
      .locator("main .legal-body > ul li:not(:has(> p)), main .legal-body > ul li > p")
      .evaluateAll((nodes) => [...new Set(nodes.map((node) => getComputedStyle(node).color))]);
    expect(colours, `at ${width}px`).toHaveLength(1);
    const closing = page.locator("main .legal-body li > p", { hasText: "We keep each access token" });
    const gap = await closing.evaluate(
      (node) => node.getBoundingClientRect().top - node.previousElementSibling.getBoundingClientRect().bottom
    );
    expect(gap, `at ${width}px`).toBeGreaterThanOrEqual(12);
  }
});

test("on a phone one sample report tab label is always cut by the edge of the row", async ({ page }) => {
  for (const width of [320, 390, 393, 430]) {
    await openNewLook(page, "/demo", width);
    const cut = await page.locator(".demo-tablist").evaluate((strip) => {
      const edge = strip.getBoundingClientRect().right;
      return [...strip.children].filter((tab) => {
        const words = document.createRange();
        words.selectNodeContents(tab);
        const box = words.getBoundingClientRect();
        return box.left <= edge - 12 && box.right >= edge + 12;
      }).length;
    });
    expect(cut, `at ${width}px`).toBe(1);
  }
});

test("on a wide screen each feature section puts its heading beside its text and fills the width", async ({ page }) => {
  for (const slug of ["ai-answer-tracking", "fix-pack", "autopilot", "link-outreach"]) {
    await openNewLook(page, `/features/${slug}`, 1440);
    const sections = await page.locator("main > .feature-shot ~ .band").evaluateAll((bands) =>
      bands.map((band) => {
        const heading = band.querySelector("h2").getBoundingClientRect();
        const text = band.querySelector("h2 + *").getBoundingClientRect();
        const box = band.getBoundingClientRect();
        return {
          beside: text.left >= heading.right,
          level: Math.abs(text.top - heading.top) < 16,
          used: (text.right - box.left) / box.width
        };
      })
    );
    expect(sections, slug).toHaveLength(4);
    for (const section of sections) {
      expect(section, slug).toMatchObject({ beside: true, level: true });
      expect(section.used, slug).toBeGreaterThan(0.75);
    }
  }
});

for (const javaScriptEnabled of [true, false]) {
  test(`the answer to the recovery form keeps the new look header ${javaScriptEnabled ? "with" : "without"} script`, async ({
    browser,
    baseURL
  }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/account/recovery?look=new");
    await page.getByLabel("The account’s email").fill("owner@acme.example");
    await page.getByLabel("Your email").fill("backup@acme.example");
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Check your email" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await expect(page.locator(".site-header").getByRole("link", { name: "Start free" })).toBeVisible();
    await context.close();
  });
}
