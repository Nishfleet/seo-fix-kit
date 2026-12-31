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
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll('link[rel="stylesheet"]')].some(
          (link) => link.href.includes("new-look-site") && link.sheet
        )
      )
    )
    .toBe(true);
};

const boxes = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    })
  );

const spread = (values) => Math.max(...values) - Math.min(...values);

test("an opened area of the check catalogue fills its width and lines its titles up", async ({ page }) => {
  for (const [width, columns] of [
    [320, 1],
    [390, 1],
    [820, 1],
    [1024, 2],
    [1440, 2]
  ]) {
    await open(page, "/checks", width);
    const area = page.locator("details.check-area").nth(1);
    await area.locator("summary").click();
    const [list] = await boxes(area.locator(".check-list"));
    const rows = await boxes(area.locator(".check-list > li"));
    expect(new Set(rows.map((row) => Math.round(row.left))).size, `columns at ${width}`).toBe(columns);
    expect(Math.abs(Math.max(...rows.map((row) => row.right)) - list.right), `at ${width}`).toBeLessThan(1);
    const offsets = await area
      .locator(".check-list > li")
      .evaluateAll((items) =>
        items.map((item) => item.children[1].getBoundingClientRect().left - item.getBoundingClientRect().left)
      );
    expect(spread(offsets), `title starts at ${width}`).toBeLessThan(1);
  }
});

test("neighbouring rows of a two-column list are ruled off on one line, clear of their panel's edge", async ({
  page
}) => {
  for (const path of ["/tools", "/integrations", "/integrations/microsoft-clarity"]) {
    for (const width of [320, 390, 820, 1024, 1440]) {
      await open(page, path, width);
      const lists = await page.locator("main .row-list").evaluateAll((nodes) =>
        nodes.map((list) => {
          const links = [...list.querySelectorAll("a")].map((link) => link.getBoundingClientRect());
          const uneven = links.filter((a) =>
            links.some((b) => Math.abs(a.top - b.top) < 1 && Math.abs(a.bottom - b.bottom) > 1)
          ).length;
          const panel = list.closest("[data-band]");
          const inset = list.getBoundingClientRect().bottom - Math.max(...links.map((link) => link.bottom));
          return { uneven, inset: panel ? inset : null };
        })
      );
      expect(lists.length, path).toBeGreaterThan(0);
      for (const list of lists) {
        expect(list.uneven, `${path} at ${width}`).toBe(0);
        if (list.inset !== null) expect(list.inset, `${path} at ${width}`).toBeGreaterThanOrEqual(7);
      }
    }
  }
});

test("install steps side by side start their code boxes and Copy buttons on one line", async ({ page }) => {
  for (const width of [820, 1024, 1440]) {
    await open(page, "/agent-skills", width);
    const steps = page.locator("main .install-steps > div");
    const columns = await boxes(steps);
    const abreast = columns.filter((step) => Math.abs(step.top - columns[0].top) < 1).length;
    expect(abreast, `at ${width}`).toBeGreaterThan(1);
    const code = (await boxes(steps.locator("pre"))).slice(0, abreast);
    const copy = (await boxes(steps.locator(".code-copy"))).slice(0, abreast);
    expect(spread(code.map((box) => box.top)), `code boxes at ${width}`).toBeLessThan(1);
    expect(spread(copy.map((box) => box.top)), `Copy buttons at ${width}`).toBeLessThan(1);
  }
});

test("the press kit's facts start in the same column as its logos and colours", async ({ page }) => {
  for (const width of [1024, 1440]) {
    await open(page, "/press", width);
    const content = await boxes(page.locator("main > section.band > h2 + :not([hidden])"));
    const logos = await boxes(page.locator("main .brand-previews"));
    expect(spread([...content, ...logos].map((box) => box.left)), `at ${width}`).toBeLessThan(1);
    const [facts] = await boxes(page.locator("main [data-band] .check-list"));
    const rows = await boxes(page.locator("main [data-band] .check-list > li"));
    expect(Math.abs(rows[0].width - facts.width), `rules span the card at ${width}`).toBeLessThan(41);
  }
});

test("the two plan buttons are one height on the narrowest phone", async ({ page }) => {
  for (const width of [320, 390]) {
    await open(page, "/pricing", width);
    const buttons = await boxes(page.locator("main .plan > .btn"));
    expect(buttons).toHaveLength(2);
    expect(spread(buttons.map((button) => button.height)), `at ${width}`).toBeLessThan(1);
  }
});

test("a feature's phone capture sits on a full-width well on a tablet", async ({ page }) => {
  for (const slug of ["ai-answer-tracking", "fix-pack", "autopilot", "link-outreach"]) {
    for (const width of [600, 820, 900]) {
      await open(page, `/features/${slug}`, width);
      const frame = page.locator("main .feature-shot-frame");
      await expect(frame).toHaveCSS("background-color", "rgb(245, 247, 250)");
      const [well] = await boxes(frame);
      const [title] = await boxes(page.locator("main section.band").first());
      const [image] = await boxes(frame.locator("img"));
      expect(Math.abs(well.width - title.width), `${slug} at ${width}`).toBeLessThan(2);
      expect(Math.round(image.width), `${slug} at ${width}`).toBeLessThanOrEqual(390);
      expect(image.width, `${slug} at ${width}`).toBeGreaterThan(385);
    }
  }
});

test("the checklist says without JavaScript that ticks are not kept", async ({ browser, baseURL }) => {
  for (const look of ["new", "old"]) {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    if (look === "new") await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await context.newPage();
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/tools/seo-checklist");
      await expect(page.locator("[data-checklist] .no-script-note"), `${look} look`).toContainText(
        "not counted or saved"
      );
      await expect(page.locator("[data-checklist] .no-script-note")).toBeVisible();
    }
    await context.close();
  }
});
