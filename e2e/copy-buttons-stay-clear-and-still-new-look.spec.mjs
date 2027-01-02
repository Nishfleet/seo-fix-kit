import { expect, test } from "./fixtures.mjs";
import { withServerLook } from "../worker/lib/new-look.js";
import { serverErrorHtml } from "../worker/routes/pages/system-pages.js";

test.use({ allowFailedRequests: true });

const WIDTHS = [320, 390, 820, 1024, 1440];
const CODE_PAGES = [
  "/docs/crawler",
  "/docs/api-keys",
  "/docs/webhooks",
  "/docs/mcp",
  "/docs/api",
  "/agent-skills",
  "/demo",
  "/tools/meta-tags",
  "/tools/open-graph",
  "/tools/schema",
  "/tools/robots-txt",
  "/tools/llms-txt",
  "/tools/hreflang",
  "/tools/redirects",
  "/tools/sitemap-generator",
  "/tools/utm-builder",
  "/tools/disavow",
  "/check"
];
const COPY_PAGES = [...CODE_PAGES, "/ai-prompts", "/broken-for-copy"];
const LONG = `<meta property="og:image" content="https://example.com/${"longfilename".repeat(20)}.jpg" />`;
const CHECK = {
  ok: true,
  checkedUrl: "https://example.com/",
  finalUrl: "https://example.com/",
  score: 60,
  projectedScore: null,
  fixPrompt: "Fix the description.",
  crawlers: [],
  measured: {},
  guards: [],
  findings: [{ severity: "warning", title: "Missing image", why: "No preview.", proposedMarkup: LONG, scoreGain: 5 }],
  nextStep: "Create a free account.",
  boundary: "Measured once."
};
const COPIES = "button:is(.code-copy, .prompt-copy, .copy, .ref-copy, [data-copy])";

const open = async (page, path) => {
  await page.goto(path === "/broken-for-copy" ? path : `${path}?look=new`);
  if (path === "/check") {
    await page.getByLabel("Public page URL").fill("https://example.com/");
    await page.getByRole("button", { name: "Check this page" }).click();
    await expect(page.locator(".result-card")).toBeVisible();
  }
  await page.evaluate(async () => {
    for (const fold of document.querySelectorAll("main details")) fold.open = true;
    await document.fonts.ready;
  });
  await expect(page.locator(`${COPIES}:visible`).first()).toBeVisible();
};

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(isMobile, "the widths are set here, phones included");
  await page.addInitScript(() => {
    window.refuseCopy = false;
    document.execCommand = () => false;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => (window.refuseCopy ? Promise.reject(new Error("denied")) : Promise.resolve()) }
    });
  });
  await page.route("**/broken-for-copy", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: withServerLook(serverErrorHtml({ reference: "ref-1234" }), { final: true })
    })
  );
  await page.route("**/api/public-check", (route) => route.fulfill({ json: CHECK }));
});

for (const path of CODE_PAGES) {
  test(`no Copy button lies over code on ${path}`, async ({ page }) => {
    test.slow();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, path);
      const covered = await page.evaluate((selector) => {
        const boxes = (query) =>
          [...document.querySelectorAll(query)]
            .filter((node) => node.checkVisibility())
            .map((node) => [node, node.getBoundingClientRect()]);
        const code = boxes("main pre, main code.snippet");
        return boxes(selector).flatMap(([button, over]) =>
          code
            .filter(
              ([, under]) =>
                over.left < under.right - 0.5 &&
                over.right > under.left + 0.5 &&
                over.top < under.bottom - 0.5 &&
                over.bottom > under.top + 0.5
            )
            .map(([node]) => `${button.getAttribute("aria-label")} over ${node.textContent.slice(0, 40)}`)
        );
      }, COPIES);
      expect(covered, `${path} at ${width}px`).toEqual([]);
    }
  });
}

const layout = (page) =>
  page.evaluate((selector) => {
    const size = (node) => {
      const box = node.getBoundingClientRect();
      return `${Math.round(box.width)}x${Math.round(box.height)}`;
    };
    return {
      page: document.documentElement.scrollHeight,
      buttons: [...document.querySelectorAll(selector)]
        .filter((node) => node.checkVisibility())
        .map((node) => `${size(node)} in ${size(node.parentElement)}`)
    };
  }, COPIES);

const pressAll = async (page, answer) => {
  const buttons = await page.locator(`${COPIES}:visible`).elementHandles();
  await page.evaluate((nodes) => nodes.forEach((node) => node.click()), buttons);
  await expect
    .poll(() => page.evaluate(([nodes]) => nodes.map((node) => node.textContent), [buttons]))
    .toEqual(buttons.map(() => answer));
};

const STILL = COPY_PAGES.flatMap((path) =>
  path === "/docs/api"
    ? WIDTHS.map((width) => ({ path, widths: [width], at: ` at ${width}px` }))
    : [{ path, widths: WIDTHS, at: "" }]
);

for (const { path, widths, at } of STILL) {
  test(`pressing Copy moves nothing on ${path}${at}, whether it works or not`, async ({ page }) => {
    test.slow();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.install();
      await open(page, path);
      await page.clock.runFor(1000);
      const before = await layout(page);
      await pressAll(page, "Copied");
      expect(await layout(page), `${path} at ${width}px after a copy`).toEqual(before);
      await page.evaluate(() => (window.refuseCopy = true));
      await pressAll(page, "Couldn't copy");
      expect(await layout(page), `${path} at ${width}px after a refused copy`).toEqual(before);
    }
  });
}

test("a Copy button never reaches past its code block, even in a fold that is still closed", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/docs/api?look=new");
  await expect(page.locator(".api-fold .code-copy").first()).toBeAttached();
  const outside = await page.evaluate(
    () =>
      [...document.querySelectorAll(".code-wrap > .code-copy")].filter((button) => {
        const box = button.getBoundingClientRect();
        const wrap = button.parentElement.getBoundingClientRect();
        return box.width > 1 && (box.left < wrap.left - 0.5 || box.right > wrap.right + 0.5);
      }).length
  );
  expect(outside).toBe(0);
});
