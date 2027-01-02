import { expect, test } from "./fixtures.mjs";

const contrast = (one, two) => {
  const luminance = (rgb) => {
    const [r, g, b] = rgb
      .match(/\d+(\.\d+)?/g)
      .slice(0, 3)
      .map(Number)
      .map((value) => {
        const channel = value / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

test.describe("help articles on a narrow screen", () => {
  test.use({ javaScriptEnabled: false });

  test("open a closed menu of every help article from the top of the article, with no scripts", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/docs/first-audit?look=new");
    const menu = page.locator("main details.help-jump");
    await expect(menu).toBeVisible();
    await expect(menu).not.toHaveAttribute("open", "");
    const nav = menu.getByRole("navigation", { name: "Help centre" });
    await expect(nav).toBeHidden();
    await menu.locator("summary").click();
    await expect(nav).toBeVisible();
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Run your first audit");
    const groups = await page
      .locator("main .side-help details > summary")
      .evaluateAll((items) => items.map((item) => item.textContent.trim()));
    const listed = await nav.locator(":scope > ul > li > span").allTextContents();
    expect(listed).toEqual(groups);
    expect(await nav.locator("ul ul a").count()).toBe(await page.locator("main .side-help li a").count());
    const articleTop = await page
      .locator("main article.help-article")
      .evaluate((node) => node.getBoundingClientRect().top);
    const menuTop = await menu.evaluate((node) => node.getBoundingClientRect().top);
    expect(menuTop).toBeLessThan(articleTop);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(menu).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Help centre" })).toBeVisible();
  });
});

test("the help article menu keeps its label on one line on the narrowest phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/docs/first-audit?look=new");
  const summary = page.locator("main details.help-jump > summary");
  await expect(summary).toBeVisible();
  const lines = await summary.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node.firstChild);
    const hint = node.querySelector("span").getBoundingClientRect();
    return { label: range.getClientRects().length, under: hint.top >= range.getBoundingClientRect().bottom - 1 };
  });
  expect(lines).toEqual({ label: 1, under: true });
});

test.describe("help center index in the new look", () => {
  test("a phone shows each group folded with its article count, and a tap or a search opens it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/docs?look=new");
    const groups = page.locator("main .help-category");
    const total = await groups.count();
    expect(total).toBeGreaterThan(5);
    await expect(page.locator("main [data-help-card] a")).toHaveCount(await page.locator("[data-help-card]").count());
    expect(await page.locator("main [data-help-card]:visible").count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(6000);
    const first = groups.first().locator("details.help-group");
    await expect(first.locator("summary")).toHaveText(/^\d+ articles?$/);
    await first.locator("summary").click();
    await expect(first.locator("[data-help-card]").first()).toBeVisible();

    await page.getByLabel("Search the help centre").fill("refund");
    const hit = page.locator("main [data-help-card]:not([hidden])").first();
    await expect(hit).toBeVisible();
  });

  test("typing a search finds articles by their text, puts title matches first and counts matches in each group", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/docs?look=new");
    await page.getByLabel("Search the help centre").fill("sitemap");
    for (const slug of ["fix-files", "site-migration", "index-now"])
      await expect(page.locator(`main [data-help-card][data-slug="${slug}"]`)).toBeVisible();
    for (const group of await page.locator("main .help-category:not([hidden])").all()) {
      const shown = await group.locator("[data-help-card]:not([hidden])").count();
      await expect(group.locator("summary")).toHaveText(`${shown} ${shown === 1 ? "match" : "matches"}`);
    }
    await page.getByLabel("Search the help centre").fill("api key");
    await expect(page.locator("main [data-help-card]:not([hidden])").first()).toHaveAttribute("data-slug", "api-keys");
    await page.getByLabel("Search the help centre").fill("");
    const first = page.locator("main .help-category").first();
    const total = await first.locator("[data-help-card]").count();
    await expect(first.locator("summary")).toHaveText(`${total} ${total === 1 ? "article" : "articles"}`);
  });

  test("a search link keeps every article the server found once the page's script runs", async ({ page }) => {
    await page.goto("/docs?look=new&q=sitemap");
    await expect(page.locator("main [data-help-card][data-slug='site-migration']")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.locator("main [data-help-card][data-slug='site-migration']")).toBeVisible();
    await expect(page.locator("main [data-help-card][data-slug='index-now']")).toBeVisible();
    await expect(page.locator("#help-count")).toHaveText(/^\d+ articles$/);
  });

  test("a wide screen shows every card with no group toggles", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/docs?look=new");
    const cards = page.locator("main [data-help-card]");
    expect(await cards.count()).toBeGreaterThan(40);
    await expect(page.locator("main [data-help-card]:visible")).toHaveCount(await cards.count());
    await expect(page.locator("main details.help-group > summary:visible")).toHaveCount(0);
  });
});

test.describe("API reference on a wide screen", () => {
  test("each endpoint shows its request beside its text with its response under it, and the code stays in view while the text scrolls", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/docs/api?look=new");
    const endpoint = page.locator("#createAudit");
    const text = endpoint.locator("> p").first();
    const examples = endpoint.locator("> details.api-examples");
    await expect(examples.locator("pre.api-code")).toHaveCount(2);
    await expect(examples.locator("pre.api-code").first()).toBeVisible();
    await expect(examples.locator("pre.api-code").last()).toBeVisible();
    await expect(examples.getByRole("tab", { name: "curl" })).toBeVisible();
    const [textBox, codeBox] = [await text.boundingBox(), await examples.boundingBox()];
    expect(codeBox.x).toBeGreaterThanOrEqual(textBox.x + textBox.width);
    expect(Math.abs(codeBox.y - (await endpoint.locator("h3").boundingBox()).y)).toBeLessThan(24);

    await expect(endpoint.locator("> details.api-more > summary")).toBeHidden();
    await expect(endpoint.locator("ul.api-param-list")).toBeVisible();
    const header = await page.locator(".site-header").evaluate((node) => node.getBoundingClientRect().bottom);
    await endpoint.locator("ul.api-param-list").evaluate((node) => node.scrollIntoView({ block: "end" }));
    await page.evaluate(() => window.scrollBy(0, 40));
    const stuck = await examples.evaluate((node) => node.getBoundingClientRect().top);
    const articleTop = await endpoint.evaluate((node) => node.getBoundingClientRect().top);
    expect(articleTop).toBeLessThan(header);
    expect(stuck).toBeGreaterThanOrEqual(header);
    await expect(examples.locator("pre.api-code").last()).toBeInViewport();
  });
});

test.describe("reading pages on a wide screen", () => {
  test("help articles and the security page stop prose at about seventy characters a line", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [path, selector] of [
      ["/docs/first-audit", "main article.help-article p"],
      ["/security", "main .band p, main .band li, main .hero .lead"]
    ]) {
      await page.goto(`${path}?look=new`);
      const widest = await page
        .locator(selector)
        .evaluateAll((nodes) =>
          Math.max(
            ...nodes.map((node) => node.getBoundingClientRect().width / parseFloat(getComputedStyle(node).fontSize))
          )
        );
      expect(widest, path).toBeLessThanOrEqual(40);
    }
  });

  test("the changelog puts each week's date in a column beside its changes", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/changelog?look=new");
    const week = page.locator("main .changelog-week").first();
    const date = await week.locator("> h2").boundingBox();
    const list = await week.locator("> h3").first().boundingBox();
    expect(list.x).toBeGreaterThan(date.x + date.width);
    expect(Math.abs(list.y - date.y)).toBeLessThan(24);
    const changes = await week.locator("> ul").first().boundingBox();
    expect(changes.y - (list.y + list.height)).toBeLessThan(24);
  });

  test("every entry in the legal pages' contents list fits on one line", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/privacy", "/terms", "/dpa"]) {
      await page.goto(`${path}?look=new`);
      const wrapped = await page
        .locator("main .legal-toc a")
        .evaluateAll((links) =>
          links.filter((link) => link.getClientRects().length > 1).map((link) => link.textContent)
        );
      expect(wrapped, path).toEqual([]);
    }
  });
});

test.describe("phone reading in the new look", () => {
  test("the sample report's first button sits near the top, with the rest of its intro one tap away", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/demo?look=new");
    const button = page.locator("main .demo-cta .btn").first();
    expect((await button.boundingBox()).y).toBeLessThan(480);
    const more = page.locator("main details.demo-lead-more");
    await expect(more).not.toHaveAttribute("open", "");
    await more.locator("summary").click();
    await expect(more).toContainText("Every number, problem and fix below is real output from our audit engine");
  });

  test("the compare index stacks each tool's columns with no text under 14px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/vs?look=new");
    const block = page.locator("main .compare-blocks > li").first();
    const sizes = await page
      .locator("main .compare-blocks :is(p, dt, dd, a)")
      .evaluateAll((nodes) => nodes.map((node) => parseFloat(getComputedStyle(node).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14);
    const columns = await block
      .locator("dl > div")
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().x));
    expect(new Set(columns).size).toBe(1);
  });

  test("a blog post keeps the brand name in its byline on one line and says how long it takes to read", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/blog/robots-txt-mistakes?look=new");
    const byline = page.locator("main .byline");
    await expect(byline).toContainText(/\d+ min read$/);
    const name = byline.locator(".nowrap");
    await expect(name).toHaveText("SEO Fix Kit");
    expect(await name.evaluate((node) => node.getClientRects().length)).toBe(1);
  });
});

test.describe("home hero card", () => {
  test("the Pause control closes the crawl map card and the rerun row is drawn before the rerun lands", async ({
    page
  }) => {
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh .crawl-demo-card"));
    const demo = page.locator(".crawl-demo");
    await demo.scrollIntoViewIfNeeded();
    await expect(demo).not.toHaveAttribute("data-stage", "done");
    const row = await page.locator(".crawl-demo-rerun").evaluate((node) => ({
      shown: Number(getComputedStyle(node).opacity) * Number(getComputedStyle(node.lastElementChild).opacity),
      fill: getComputedStyle(node).backgroundColor
    }));
    expect(row.shown).toBeGreaterThan(0.2);
    const parts = await page.evaluate(() => {
      const card = document.querySelector(".crawl-demo-card");
      const strip = document.querySelector(".crawl-demo > figcaption");
      const toggle = document.querySelector(".crawl-demo-toggle").getBoundingClientRect();
      return {
        gap: Math.abs(Math.round(strip.getBoundingClientRect().top - card.getBoundingClientRect().bottom)),
        same: getComputedStyle(strip).backgroundColor === getComputedStyle(card).backgroundColor,
        inside: toggle.left >= card.getBoundingClientRect().left && toggle.right <= card.getBoundingClientRect().right
      };
    });
    expect(parts).toEqual({ gap: 0, same: true, inside: true });
  });
});

test.describe("form fields in the new look", () => {
  test("a field's edge stands out at 3:1 at rest and takes the buttons' 2px ring on focus", async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "keyboard focus");
    await page.goto("/docs?look=new");
    const field = page.getByLabel("Search the help centre");
    const rest = await field.evaluate((node) => getComputedStyle(node).borderTopColor);
    expect(contrast(rest, "rgb(255, 255, 255)")).toBeGreaterThanOrEqual(3);
    await page.keyboard.press("Tab");
    await field.focus();
    const ring = await field.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.outlineStyle, style.outlineWidth, style.outlineColor];
    });
    const button = await page.locator(".site-header .header-cta").evaluate((node) => {
      node.focus();
      const style = getComputedStyle(node);
      return [style.outlineStyle, style.outlineWidth, style.outlineColor];
    });
    expect(ring).toEqual(["solid", "2px", button[2]]);
  });
});

test.describe("tap targets on a touch screen", () => {
  test("nav links, buttons, folds and tabs are at least 44px tall", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch screens only");
    const short = [];
    for (const [path, selector] of [
      ["/docs/api?look=new", "main :is(.api-tabs button, details > summary, .btn)"],
      ["/pricing?look=new", ".site-header :is(.brand, .header-cta, .site-menu-button), .site-foot nav > a, main .btn"],
      ["/demo?look=new", "main :is(.demo-tabs a, details > summary, .btn)"]
    ]) {
      await page.goto(path);
      short.push(
        ...(await page.locator(selector).evaluateAll((nodes) =>
          nodes
            .filter((node) => node.checkVisibility())
            .filter((node) => node.getBoundingClientRect().height < 43.5)
            .map((node) => `${node.className || node.tagName}: ${Math.round(node.getBoundingClientRect().height)}`)
        ))
      );
    }
    expect(short).toEqual([]);
  });
});
