import { expect, test } from "./fixtures.mjs";

const TABLET = { hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 } };

async function shortTargets(page, selector) {
  return page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getClientRects().length && node.getBoundingClientRect().height < 40)
        .map((node) => `${node.textContent.trim().slice(0, 40)} ${Math.round(node.getBoundingClientRect().height)}`)
    );
}

const EXTRA_TEMPLATES = ["/glossary/canonical-tag", "/this-page-does-not-exist"];

async function publicTemplates(request) {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
  const byTemplate = new Map();
  for (const path of [...paths, ...EXTRA_TEMPLATES]) {
    const parts = path.split("/").filter(Boolean);
    const own = parts.length < 2 || parts[0] === "tools" || path === "/docs/api";
    const key = own ? path : `/${parts[0]}/*`;
    if (!byTemplate.has(key)) byTemplate.set(key, path);
  }
  return [...byTemplate.values()];
}

async function smallStandAloneTargets(page, query, min) {
  return page.evaluate(
    ([query, min]) => {
      if (!window.matchMedia(query).matches) return [`the page does not match ${query}`];
      for (const fold of document.querySelectorAll("main details:not([open])")) fold.open = true;
      const isInline = (node) => /^inline/.test(getComputedStyle(node).display);
      const words = (text) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
      const inProse = (link) => {
        if (getComputedStyle(link).display !== "inline") return false;
        let block = link.parentElement;
        while (isInline(block)) block = block.parentElement;
        const walker = document.createTreeWalker(block, 4);
        let own = "";
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (text.parentElement.closest("a, button")) continue;
          let holder = text.parentElement;
          while (holder !== block && isInline(holder)) holder = holder.parentElement;
          if (holder === block) own += ` ${text.data}`;
        }
        return words(own) > 2 && words(own) >= words(link.textContent);
      };
      const onPage = (box) => box.right > 0 && box.bottom > -window.scrollY && box.left < window.innerWidth;
      return [...document.querySelectorAll('body :is(a[href], button, summary, [role="tab"])')]
        .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== "hidden")
        .filter((node) => !node.closest('[inert], [aria-hidden="true"]'))
        .filter((node) => node.matches("summary") || !node.closest("details:not([open])"))
        .filter((node) => onPage(node.getBoundingClientRect()))
        .filter((node) => {
          const box = node.getBoundingClientRect();
          return box.height < min - 0.5 || box.width < min - 0.5;
        })
        .filter((node) => !(node.matches("a") && inProse(node)))
        .map((node) => {
          const box = node.getBoundingClientRect();
          const where = node.closest("header, footer, main")?.localName || "body";
          const name = (node.textContent.trim() || node.getAttribute("aria-label") || "").replace(/\s+/g, " ");
          return `${where} ${node.localName} "${name.slice(0, 40)}" ${box.width.toFixed(1)}x${box.height.toFixed(1)}`;
        });
    },
    [query, min]
  );
}

async function openTargetPage(page, path) {
  await page.goto(path);
  if (path === "/") await page.locator("main .crawl-demo-toggle").waitFor();
}

const POINTERS = [
  {
    name: "on a touch screen every stand-alone button, tab, fold and link on every public page is at least 44px each way",
    context: { hasTouch: true, isMobile: true },
    query: "(pointer: coarse)",
    widths: [390, 820],
    min: 44
  },
  {
    name: "with a mouse every stand-alone button, tab, fold and link on every public page is at least 24px each way",
    context: {},
    query: "(pointer: fine)",
    widths: [1024, 1440],
    min: 24
  }
];

const PARTS = 3;

for (const pointer of POINTERS)
  for (let part = 0; part < PARTS; part += 1)
    test(`${pointer.name} (part ${part + 1} of ${PARTS})`, async ({ browser, baseURL, request }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the size is set here, so one project is enough");
      test.slow();
      const everyTemplate = await publicTemplates(request);
      expect(everyTemplate.length).toBeGreaterThan(40);
      const templates = everyTemplate.filter((path, index) => index % PARTS === part);
      const context = await browser.newContext({
        ...pointer.context,
        baseURL,
        viewport: { width: pointer.widths[0], height: 900 }
      });
      await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
      const page = await context.newPage();
      const small = [];
      for (const path of templates) {
        for (const width of pointer.widths) {
          await page.setViewportSize({ width, height: 900 });
          if (width === pointer.widths[0]) await openTargetPage(page, path);
          for (const target of await smallStandAloneTargets(page, pointer.query, pointer.min))
            small.push(`${path} @${width}: ${target}`);
        }
      }
      expect(small).toEqual([]);
      await context.close();
    });

test("with a mouse the reference guidance link and each API error-code link are at least 24px tall", async ({
  browser,
  baseURL
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the size is set here, so one project is enough");
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/issues/broken-links");
  const guidance = await page.getByRole("link", { name: "Read the reference guidance" }).boundingBox();
  expect(guidance.height).toBeGreaterThanOrEqual(24);
  await page.goto("/docs/api");
  const codes = await page
    .locator('main a[href^="#err-"]')
    .evaluateAll((links) =>
      links.filter((link) => link.getClientRects().length).map((link) => link.getBoundingClientRect().height)
    );
  expect(codes.length).toBeGreaterThan(0);
  expect(Math.min(...codes)).toBeGreaterThanOrEqual(24);
  await context.close();
});

test("the checklist's Open tool links are at least 24px tall with a mouse and 44px on touch", async ({
  browser,
  baseURL
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the size is set here, so one project is enough");
  for (const [context, min] of [
    [{ viewport: { width: 1440, height: 900 } }, 24],
    [{ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } }, 44]
  ]) {
    const browserContext = await browser.newContext({ ...context, baseURL });
    await browserContext.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await browserContext.newPage();
    await page.goto("/tools/seo-checklist");
    const links = page.locator("main .checklist-item a", { hasText: "Open tool" });
    await expect(links.first()).toBeVisible();
    const heights = await links.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(min);
    await browserContext.close();
  }
});

test("on a 320px touch phone the support email link is at least 44px tall", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  await page.goto("/support?look=new");
  const box = await page.locator("main a.support-mail").boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  await context.close();
});

test("on a 320px touch phone the other comparisons stack one link per line and end without a full stop", async ({
  browser
}) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  await page.goto("/vs/ahrefs-webmaster-tools?look=new");
  const row = page.locator("main p.dot-links", { hasText: "Other comparisons" });
  await expect(row).not.toContainText(/\.\s*$/);
  const lefts = await row
    .locator(".dot-item")
    .evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
  expect(lefts.length).toBeGreaterThan(5);
  expect(new Set(lefts).size).toBe(1);
  await context.close();
});

test("the chat button stays hidden until its stylesheet has loaded, so it never shows as a small unstyled button", async ({
  page
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the chat button only floats on screens 1260px and wider");
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/chat.css", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/pricing?look=new");
  await page.waitForTimeout(300);
  await expect(page.locator("#sfk-chat .sfk-chat-toggle")).toBeHidden();
  release();
  await expect(page.locator("#sfk-chat .sfk-chat-toggle")).toBeVisible();
});

test("on a touch tablet the logo, help sidebar links and check-area headers are at least 40px tall", async ({
  browser
}) => {
  const context = await browser.newContext(TABLET);
  const page = await context.newPage();
  await page.goto("/docs/first-audit?look=new");
  await page.waitForFunction(() => document.querySelector("main .side-nav a"));
  expect(await shortTargets(page, ".site-header .brand, main .side-nav a")).toEqual([]);
  await page.goto("/checks?look=new");
  expect(await shortTargets(page, "main .check-area > summary")).toEqual([]);
  await context.close();
});

test("a tap anywhere on a check row opens that check's issue page", async ({ browser }) => {
  const context = await browser.newContext(TABLET);
  const page = await context.newPage();
  await page.goto("/checks?look=new");
  const row = page.locator("main .check-list li:has(> a)").first();
  await row.evaluate((node) => node.closest("details")?.setAttribute("open", ""));
  const href = await row.locator("a").getAttribute("href");
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2);
  await expect(page).toHaveURL(href);
  await context.close();
});

test("the chat button is hidden while the phone menu is open", async ({ browser }) => {
  const context = await browser.newContext(TABLET);
  const page = await context.newPage();
  await page.goto("/support?look=new");
  await page.locator(".site-menu-button").click();
  await expect(page.locator("#site-nav[data-open]")).toBeVisible();
  await expect(page.locator("#sfk-chat")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#site-nav[data-open]")).toHaveCount(0);
  await context.close();
});

test("the home inbox card keeps a very long email inside the card on a 320px phone", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  await page.route("**/api/access/request", (route) => route.fulfill({ json: { ok: true, status: "sent" } }));
  await page.goto("/?look=new");
  await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
  await page.locator("#email").fill(`averyveryverylongmailboxname.forthetest@${"sub".repeat(6)}.shop.example`);
  await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
  const card = page.locator(".access-sent");
  await expect(card).toBeVisible();
  const overflow = await card.evaluate((node) =>
    [...node.querySelectorAll("strong, a, button")].some(
      (child) => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 1
    )
  );
  expect(overflow).toBe(false);
  expect(await card.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  await context.close();
});

test.describe("failed and slow checks", () => {
  test.use({ allowFailedRequests: true });

  test("a live tool says the check didn't run when the server fails without a message", async ({ page }) => {
    await page.route("**/api/tools/live", (route) => route.fulfill({ status: 502, json: {} }));
    await page.goto("/tools/redirect-checker");
    await page.getByLabel("Page URL").fill("http://shop.example/old");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const output = page.locator("[data-tool-output]");
    await expect(output.getByText(/didn’t run/).first()).toBeVisible();
    await expect(output).not.toContainText("undefined");
  });

  test("the page check keeps focus on its button while a check runs", async ({ page }) => {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/api/public-check", async (route) => {
      await held;
      await route.fulfill({ status: 500, json: { error: "Rendering timed out.", code: "RENDER_TIMEOUT" } });
    });
    await page.goto("/check?look=new");
    await page.locator("#url-input").fill("https://example.com");
    await page.locator("#check-button").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#check-button")).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator("#check-button")).toBeFocused();
    await page.keyboard.press("Enter");
    release();
    await expect(page.locator("#check-button")).not.toHaveAttribute("aria-disabled", "true");
  });
});
