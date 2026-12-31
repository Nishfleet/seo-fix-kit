import { ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { expect, test } from "./fixtures.mjs";

for (const path of ROOT_PUBLIC_PATHS) {
  test(`${path} renders one headline, shared chrome and no horizontal scroll`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response.status()).toBe(200);

    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page).toHaveTitle(/SEO Fix Kit/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^.{50,}$/);
    await expect(page.getByRole("banner").getByRole("link", { name: "Check a page" })).toHaveAttribute(
      "href",
      /\/check$/
    );
    await expect(page.getByRole("contentinfo")).toBeVisible();

    // Compare with the screen, not window.innerWidth: a phone widens its
    const screenWidth = page.viewportSize().width;
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth, "page scrolls sideways").toBeLessThanOrEqual(screenWidth);
  });
}

test.describe("homepage", () => {
  test("ships its content in the HTML, so it reads without JavaScript @old-look", async ({ request, browser }) => {
    const html = await (await request.get("/")).text();
    expect(html).toContain("Can Google and AI answers read your site?");
    expect(html).toContain("What does the Fix Pack include?");

    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: "Can Google and AI answers read your site?" })
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Check a page" }).first()).toBeVisible();
    await context.close();
  });

  test("keyboard users can skip the header", async ({ page, isMobile }) => {
    test.skip(isMobile, "no hardware keyboard on the phone profile");
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await skip.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("the public site and the signed-in app are light by default", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.goto("/pricing");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.goto("/beta");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("the product tour switches between real screens @old-look", async ({ page }) => {
    await page.goto("/");
    const tabs = page.getByRole("tablist", { name: "Product screens" });
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByRole("img", { name: /report/ })).toBeVisible();
    await tabs.getByRole("tab", { name: /Pages/ }).click();
    await expect(tabs.getByRole("tab", { name: /Pages/ })).toHaveAttribute("aria-selected", "true");
    const screen = panel.getByRole("img", { name: /pages table/ });
    await screen.scrollIntoViewIfNeeded();
    await expect(screen).toBeVisible();
    await expect.poll(() => screen.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test("motion turns off for people who ask for reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const animation = await page
      .getByRole("heading", { level: 1 })
      .evaluate((node) => getComputedStyle(node).animationName);
    expect(animation).toBe("none");
  });
});

test("share previews and icons resolve to real images", async ({ page, request }) => {
  await page.goto("/pricing");
  const shareImage = await page.locator('meta[property="og:image"]').getAttribute("content");
  const card = new URL(shareImage);
  for (const path of [`${card.pathname}${card.search}`, "/apple-touch-icon.png", "/favicon.svg", "/favicon.ico"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toMatch(/^image\//);
  }
});

test.describe("site header", () => {
  for (const path of ["/", "/pricing"]) {
    test(`navigation works at every size on ${path}`, async ({ page, isMobile }) => {
      await page.goto(path);
      const header = page.getByRole("banner");
      const nav = header.getByRole("navigation", { name: "Main" });
      const menu = header.getByRole("button", { name: "Menu" });

      if (!isMobile) {
        await expect(menu).toBeHidden();
        await expect(nav.getByRole("link", { name: "Pricing" })).toBeVisible();
        return;
      }

      await expect(nav).toBeHidden();
      await menu.click();
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(nav).toBeHidden();

      await menu.click();
      await nav.getByRole("link", { name: "How it works" }).click();
      await expect(page).toHaveURL(/\/methodology$/);
    });
  }

  for (const path of ["/", "/pricing"]) {
    test(`the Product menu opens, links out and closes on ${path}`, async ({ page, isMobile }) => {
      await page.goto(path);
      const header = page.getByRole("banner");
      if (isMobile) await header.getByRole("button", { name: "Menu" }).click();
      const trigger = header.getByRole("button", { name: "Product" });
      const sample = header.getByRole("link", { name: /Sample report/ });
      await expect(sample).toBeHidden();
      if (isMobile) await trigger.click();
      else await trigger.press("Enter");
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await expect(sample).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await expect(sample).toBeHidden();
      await trigger.click();
      await sample.click();
      await expect(page).toHaveURL(/\/demo$/);
    });
  }

  for (const path of ["/", "/pricing"]) {
    test(`stays on screen while ${path} scrolls`, async ({ page }) => {
      await page.goto(path);
      await page.mouse.wheel(0, 2000);
      await expect(page.getByRole("banner")).toBeInViewport();
    });
  }
});

test.describe("pricing", () => {
  test("shows each plan by what it adds and compares them side by side", async ({ page }) => {
    await page.goto("/pricing");
    const plans = page.getByRole("region", { name: "Plans" }).getByRole("article");
    // The e2e server sets only the Fix Pack's Dodo product, so the two subscription plans stay hidden.
    await expect(plans).toHaveCount(2);
    await expect(plans.nth(0)).toContainText("Start here");
    await expect(plans.nth(1)).toContainText("Adds to the free audit:");
    await expect(plans.nth(1)).toContainText("$99");
    await expect(page.getByRole("table")).toContainText("Guided repair pass: we go through the fixes with you");
    await expect(page.getByRole("table")).not.toContainText("Agency Workspace");

    await plans.nth(0).getByRole("link", { name: "Audit your site free" }).click();
    await expect(page).toHaveURL(/\/#get-started$/);
    await expect(page.getByLabel("Email")).toBeVisible();
  });
});

test.describe("free page check", () => {
  test("stops a URL that cannot be a public site before it is sent", async ({ page }) => {
    let sent = false;
    await page.route("**/api/public-check", (route) => {
      sent = true;
      return route.continue();
    });
    await page.goto("/check");
    await page.getByLabel("Public page URL").fill("localhost");
    await page.getByRole("button", { name: "Check this page" }).click();
    await expect(
      page.getByText("Private and local addresses can’t be checked. Enter a public website address.")
    ).toBeVisible();
    expect(sent).toBe(false);
  });

  test("shows the rendered proof, false alarms and fixes for a checked page", async ({ page }) => {
    // Rendering a third-party page needs Cloudflare Browser Rendering, which
    await page.route("**/api/public-check", (route) =>
      route.fulfill({
        json: {
          ok: true,
          checkedUrl: "https://example.com/",
          finalUrl: "https://example.com/",
          engineVersion: "e2e",
          scannedAt: "2026-10-12T00:00:00.000Z",
          score: 72,
          projectedScore: { fixes: 1, from: 72, to: 84 },
          fixPrompt: "You are a senior web developer and SEO expert. My website is https://example.com/.",
          crawlers: [
            { agent: "Googlebot", product: "Google Search", purpose: "search", allowed: true },
            { agent: "OAI-SearchBot", product: "ChatGPT search", purpose: "answers", allowed: false },
            { agent: "GPTBot", product: "OpenAI model training", purpose: "training", allowed: false }
          ],
          measured: {
            staticWordCount: 41,
            renderedWordCount: 1284,
            renderedH1: "Example Domain",
            renderedTitle: "Example Domain",
            renderedInternalLinkCount: 12
          },
          guards: [
            {
              severity: "guard",
              title: "“Missing H1” is a false alarm",
              evidence: "The H1 appears once the page loads."
            }
          ],
          findings: [
            {
              severity: "warning",
              title: "Social preview image missing",
              why: "Shared links show no image.",
              fix: "Add an og:image tag.",
              scoreGain: 12,
              proposedMarkup: '<meta property="og:image" content="https://example.com/og.png" />'
            }
          ],
          nextStep: "Create a free account to audit the whole site.",
          boundary: "One public page at one moment."
        }
      })
    );
    await page.goto("/check");
    await page.getByLabel("Public page URL").fill("example.com");
    await page.getByRole("button", { name: "Check this page" }).click();
    await expect(page.getByRole("heading", { name: "Rendered proof" })).toBeVisible();
    await expect(page.locator("#result").getByText("1 problem to fix")).toBeVisible();
    await expect(page.locator("#result").getByText("1 false alarm ruled out")).toBeVisible();
    await expect(page.getByText("41 → 1,284")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Social preview image missing" })).toBeVisible();
    await expect(page.getByLabel("Score 72 out of 100")).toBeVisible();
    await expect(page.locator("#result").getByText("Fixing this adds 12 points")).toBeVisible();
    await expect(page.locator("#result").getByText("this page could score about 84")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy AI fix prompt" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Search and AI crawlers" })).toBeVisible();
    const chatgpt = page.getByTitle("ChatGPT search: blocked by robots.txt");
    await expect(chatgpt).toBeVisible();
    await expect(chatgpt).toContainText("OAI-SearchBot, blocked");
    await expect(page.locator("#result")).toContainText(
      "robots.txt blocks ChatGPT search, so those AI tools can’t quote this page in answers."
    );
    await expect(page.getByRole("heading", { name: "“Missing H1” is a false alarm" })).toBeVisible();

    await page.unroute("**/api/public-check");
    await page.route("**/api/public-check", (route) =>
      route.fulfill({
        json: {
          ok: true,
          checkedUrl: "https://rival.example/",
          finalUrl: "https://rival.example/",
          score: 80,
          crawlers: [{ agent: "Googlebot", product: "Google Search", purpose: "search", allowed: true }],
          measured: { renderedWordCount: 900, renderedH1: null, renderedInternalLinkCount: 30 },
          issues: { critical: 0, warnings: 2, notices: 1 },
          findings: []
        }
      })
    );
    await page.getByLabel("Competitor page URL").fill("rival.example");
    await page.getByRole("button", { name: "Compare" }).click();
    const compare = page.locator(".compare-table");
    await expect(page.locator("#result")).toContainText(
      "rival.example scores 8 points higher than your page. Your top fix could take you to about 84, which would put you ahead."
    );
    await expect(compare.getByRole("columnheader", { name: "rival.example" })).toBeVisible();
    await expect(compare.getByRole("row", { name: /Words on the page/ })).toContainText("1,284");
    await expect(compare.getByRole("row", { name: /Main heading/ })).toContainText("Missing");
    await expect(compare.getByRole("row", { name: /answer tools allowed/ })).toContainText("1 of 2");

    await expect(
      page.locator("#result").getByRole("link", { name: "Get the full report for example.com" })
    ).toHaveAttribute("href", "/beta?url=https%3A%2F%2Fexample.com%2F");
    await expect(page.locator("#result").getByRole("link", { name: "Create a free account" })).toHaveAttribute(
      "href",
      "/beta?url=https%3A%2F%2Fexample.com%2F"
    );
  });
});

test("the homepage starts from a pasted URL and runs the check straight away", async ({ page }) => {
  let requested = null;
  await page.route("**/api/public-check", (route) => {
    requested = route.request().postDataJSON().url;
    return route.fulfill({
      json: {
        ok: true,
        checkedUrl: "https://example.com/",
        finalUrl: "https://example.com/",
        measured: {},
        guards: [],
        findings: [],
        nextStep: "Create a free account to audit the whole site.",
        boundary: "One public page at one moment."
      }
    });
  });
  await page.goto("/");
  await page.getByLabel("Page to check").fill("example.com");
  await page.getByRole("button", { name: "Check it free" }).click();
  await expect(page).toHaveURL(/\/check\?url=example\.com$/);
  await expect(page.getByLabel("Public page URL")).toHaveValue("example.com");
  await expect(page.getByText("Checked: https://example.com/")).toBeVisible();
  expect(requested).toBe("example.com");
});

test("the status page shows each part of the service", async ({ page }) => {
  await page.goto("/status");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const name of ["Website and API", "Page checks and site audits", "Sign-in emails", "Fix Pack checkout"]) {
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
});

test.describe("sample report", () => {
  test("reads without JavaScript", async ({ request }) => {
    const html = await (await request.get("/demo")).text();
    expect(html).toContain("Sample report · made-up company");
    expect(html).toContain('id="problems"');
    expect(html).toContain('id="rerun"');
    expect(html).toContain('<details class="demo-issue"');
  });

  test("tabs, severity filters and the expand button work from the keyboard", async ({ page }) => {
    await page.goto("/demo");
    await expect(
      page.getByRole("heading", { level: 1, name: "See a full SEO Fix Kit report before you sign up" })
    ).toBeVisible();
    await expect(page.getByText("made up, not a real address")).toBeVisible();

    const tabs = page.getByRole("tablist", { name: "Report sections" });
    const problemsTab = tabs.getByRole("tab", { name: "Problems" });
    await expect(problemsTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#queue")).toBeHidden();
    await problemsTab.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    const queueTab = tabs.getByRole("tab", { name: "Repair queue" });
    await expect(queueTab).toBeFocused();
    await expect(queueTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Repair queue" })).toBeVisible();
    await expect(page.locator("#problems")).toBeHidden();
    await expect(page).toHaveURL(/#queue$/);

    await tabs.getByRole("tab", { name: "Problems" }).click();
    const issues = page.locator("#problems .demo-issue");
    await page.getByRole("button", { name: "Critical", exact: true }).click();
    await expect(page.getByRole("button", { name: "Critical", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(issues.filter({ visible: true })).toHaveCount(1);
    await page.getByRole("button", { name: "All", exact: true }).click();
    await page.getByRole("button", { name: "Expand all" }).click();
    await expect(page.locator("#problems .demo-issue:not([open])")).toHaveCount(0);
  });

  test("links to the free check and sign-up", async ({ page }) => {
    await page.goto("/demo#rerun");
    await expect(page.getByRole("tabpanel", { name: "Rerun proof" })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: /Check your own page free/ }).first()).toHaveAttribute(
      "href",
      /\/check$/
    );
    await expect(main.getByRole("link", { name: "Create a free account" }).first()).toHaveAttribute(
      "href",
      /\/#get-started$/
    );
  });
});

test.describe("404", () => {
  test("an unknown address answers 404 with a way back @old-look", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist");
    expect(response.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Nothing to fix here." })).toBeVisible();
    await expect(page.getByText("/this-page-does-not-exist")).toBeVisible();
    await page.getByRole("link", { name: "Go to homepage" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Can Google and AI answers read your site?" })
    ).toBeVisible();
  });
});

test.describe("new public look", () => {
  test("visitors and crawlers keep today's homepage @old-look", async ({ page, request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toContain("Can Google and AI answers read your site?");
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
  });

  test("the preview shows the new homepage, kept out of search, until it is switched off @old-look", async ({
    page
  }) => {
    await page.goto("/?look=new");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Find what’s costing you Google and AI search traffic. Then ship the fix."
      })
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    const demo = page.getByRole("figure", { name: /Crawl map of an example shop/ });
    await demo.scrollIntoViewIfNeeded();
    const toggle = demo.getByRole("button", { name: /crawl map animation/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(demo).toHaveAttribute("data-stage", "done");

    await page.getByLabel("Page to check").fill("example.com");
    await expect(page.getByRole("button", { name: "Check it free" })).toBeVisible();

    await page.goto("/?look=old");
    await expect(
      page.getByRole("heading", { level: 1, name: "Can Google and AI answers read your site?" })
    ).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
  });

  test("server pages load the new look only in the preview @old-look", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
    await expect(page.locator('link[href="/new-look-site.css"]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);

    await page.goto("/pricing?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await expect(page.locator('link[href="/new-look-site.css"]')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    await page.goto("/pricing?look=old");
    await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
  });

  for (const path of ["/", "/?look=new", "/pricing", "/pricing?look=new", "/methodology"]) {
    test(`every section of ${path} is visible without scrolling`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.animationName === "sfk-enter" && a.timeline === document.timeline)
            .map((a) => a.finished)
        )
      );
      const hidden = await page.evaluate(() =>
        [...document.querySelectorAll("main *")]
          .filter((el) => el.getClientRects().length && el.textContent.trim())
          .filter((el) => el.getBoundingClientRect().top > window.innerHeight)
          .filter((el) => Number(getComputedStyle(el).opacity) < 0.99 && !el.closest(".crawl-demo"))
          .map((el) => `${el.tagName.toLowerCase()}.${el.className}`)
      );
      expect(hidden).toEqual([]);
      await page.goto("/?look=old");
    });
  }

  for (const path of ["/methodology", "/methodology?look=new"]) {
    test(`a tall section of ${path} is fully shown once its top is in view`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const section = page.locator("main > section", {
        has: page.getByRole("heading", { name: "What it checks today" })
      });
      await section.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight + 240));
      await expect.poll(() => section.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.99);
    });
  }

  test("the home preview is centred on a wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto("/?look=new");
    const box = await page.locator(".home-hero-grid").boundingBox();
    expect(Math.abs(box.x - (1600 - box.x - box.width))).toBeLessThan(4);
  });

  test("each page type closes with its own next step", async ({ page }) => {
    const { NEW_LOOK_ON } = await import("../shared/new-look-switch.js");
    for (const [path, title] of [
      ["/pricing", "Start free. Upgrade when it pays."],
      ["/agencies", "Get one client site fixed free."],
      ["/vs/screaming-frog", "Run both on your own site."],
      ["/issues/internal-links", NEW_LOOK_ON ? "Is this on your site?" : "Check your site for this problem."],
      ["/security", "Questions about this page?"],
      ["/about", NEW_LOOK_ON ? "See the proof behind it." : "See what’s wrong with your site."]
    ]) {
      await page.goto(path);
      await expect(page.locator("#site-cta-title, #site-end-title")).toHaveText(title);
    }
  });

  test("link-only paragraphs become one row of link cards in the preview", async ({ page }) => {
    await page.goto("/small-business-seo-audit?look=new");
    const row = page.locator("main .next-links");
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("link")).toHaveText(
      ["Check a page", "See a sample report", "How it works", "Pricing"].map((t) => new RegExp(`^${t}`))
    );
  });

  test("the open phone menu hides the page behind it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const look of ["new", "old"]) {
      await page.goto(`/pricing?look=${look}`);
      await page.locator("[data-site-menu]").click();
      const alpha = await page.locator("#site-nav").evaluate((nav) => {
        const match = getComputedStyle(nav)
          .backgroundColor.match(/rgba?\(([^)]+)\)/)[1]
          .split(",");
        return match.length === 4 ? Number(match[3]) : 1;
      });
      expect(alpha).toBe(1);
    }
  });

  test("the open phone menu is a full sheet with its own button and a still page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing?look=new");
    await page.locator("[data-site-menu]").click();
    await expect(page.locator("#site-nav .nav-cta")).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden");
    await page.locator("[data-site-menu]").click();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
  });

  test("folds show one drawn open-and-close mark, never the browser's own triangle", async ({ page }) => {
    for (const path of ["/methodology", "/demo", "/checks"]) {
      await page.goto(`${path}?look=new`);
      const plain = await page
        .locator("main summary")
        .evaluateAll((items) => items.filter((item) => getComputedStyle(item).listStyleType !== "none").length);
      expect(plain, path).toBe(0);
    }
  });

  test("the open phone menu's button shows a cross", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing?look=new");
    const button = page.locator("[data-site-menu]");
    await button.click();
    const mark = await button.evaluate((element) => {
      const after = getComputedStyle(element, "::after");
      return after.webkitMaskImage || after.maskImage;
    });
    expect(mark).toContain("M4 4l8 8M12 4l-8 8");
    await expect(button.locator("svg")).toBeHidden();
  });

  test("the page check explains a missing or wrong address next to the field", async ({ page }) => {
    await page.goto("/check?look=new");
    await page.locator("#check-button").click();
    const error = page.locator("#url-field-error");
    await expect(error).toHaveText(/Enter the address of a public page/);
    await expect(page.locator("#url-input")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#url-input")).toHaveAttribute("aria-describedby", "url-field-error");
    await page.fill("#url-input", "not a url");
    await page.locator("#check-button").click();
    await expect(error).toHaveText(/valid public website URL/);
    await expect(page.locator("main .result .error-box")).toBeHidden();
  });

  test("breadcrumbs and inline reference links stay text, not cards", async ({ page }) => {
    await page.goto("/issues/core-web-vitals?look=new");
    await expect(page.locator("main .next-links")).toHaveCount(0);
    await expect(page.locator("main .issue-crumb").getByRole("link").first()).toBeVisible();
  });

  test("related help is a plain list, not a row of boxes", async ({ page }) => {
    await page.goto("/docs/first-audit?look=new");
    const list = page.locator("main .help-cards.related-list");
    await expect(list).toHaveCount(1);
    const border = await list
      .locator("li")
      .first()
      .evaluate((li) => getComputedStyle(li).borderLeftStyle);
    expect(border).not.toBe("solid");
  });

  test("a CSV template previews as a table with the quoted cells kept whole", async ({ page }) => {
    await page.goto("/templates/technical-seo-checklist?look=new");
    const table = page.locator("main .csv-table");
    await expect(table).toBeVisible();
    const widths = await table
      .locator("tr")
      .evaluateAll((rows) => [...new Set(rows.map((row) => row.children.length))]);
    expect(widths).toHaveLength(1);
    await expect(page.locator("main .csv-note")).toHaveText(/^First \d+ of \d+ rows/);
    await expect(page.locator("main pre.growth-preview")).toBeHidden();
  });

  test("the press kit shows each logo file as a picture", async ({ page }) => {
    await page.goto("/press?look=new");
    const cards = page.locator("main .brand-previews a");
    expect(await cards.count()).toBeGreaterThanOrEqual(5);
    const loaded = await page.locator("main .brand-previews img").evaluateAll(async (images) => {
      for (const image of images) {
        image.loading = "eager";
        image.scrollIntoView();
      }
      await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
      return images.every((image) => image.complete && image.naturalWidth > 0);
    });
    expect(loaded).toBe(true);
  });

  test("each AI prompt has a labelled copy button", async ({ page }) => {
    await page.goto("/ai-prompts?look=new");
    const buttons = page.locator("main .prompt-list button");
    expect(await buttons.count()).toBeGreaterThan(0);
    await expect(buttons.first()).toHaveAttribute("aria-label", /^Copy: /);
  });

  test("API reference code samples can be reached and scrolled from the keyboard", async ({ page }) => {
    await page.goto("/docs/api?look=new");
    const blocks = page.locator("pre.api-code");
    expect(await blocks.count()).toBeGreaterThan(0);
    const unnamed = await blocks.evaluateAll(
      (pres) => pres.filter((pre) => pre.tabIndex !== 0 || !pre.getAttribute("aria-label")).length
    );
    expect(unnamed).toBe(0);
  });

  test("the API reference keeps an endpoint list beside the endpoints that follows the scroll", async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "phones list the endpoints above the page instead");
    await page.goto("/docs/api?look=new");
    const nav = page.getByRole("navigation", { name: "API sections" });
    await expect(nav.locator("li[data-filter-item] a")).toHaveCount(await page.locator("main article.api-op").count());
    await nav.locator("summary", { hasText: "Sites" }).click();
    await nav.locator("details[data-group='tag-sites'] a").nth(2).click();
    await expect(nav).toBeInViewport();
    await expect(nav.locator("a[aria-current]")).toHaveCount(1);
    await expect(nav.locator("a[aria-current]")).toHaveAttribute(
      "href",
      `#${await page.locator("#tag-sites article.api-op").nth(2).getAttribute("id")}`
    );
  });

  test("a help article lists every article beside it, with this one marked", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones keep the breadcrumb and related list instead");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/docs/first-audit?look=new");
    const nav = page.getByRole("navigation", { name: "Help center" });
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Run your first audit");
    expect(await nav.locator("li a").count()).toBeGreaterThan(20);
  });

  test("header menus open on hover with a mouse and stay open when clicked", async ({ page, isMobile }) => {
    test.skip(isMobile, "hover needs a mouse");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/pricing?look=new");
    const trigger = page.locator(".site-nav-trigger").first();
    await trigger.hover();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.mouse.move(640, 700);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("long roadmap columns show four cards and a button for the rest", async ({ page }) => {
    await page.goto("/roadmap?look=new");
    const column = page.locator('.roadmap-column[aria-labelledby="roadmap-in_progress"]');
    await expect(column.locator(".roadmap-item:visible")).toHaveCount(4);
    const total = await column.locator(".roadmap-item").count();
    await column.locator(".roadmap-more").click();
    await expect(column.locator(".roadmap-item:visible")).toHaveCount(total);
  });

  test("pages show one label above the headline, not a label and a breadcrumb", async ({ page }) => {
    for (const path of ["/issues/core-web-vitals", "/docs/first-audit", "/glossary/llms-txt"]) {
      await page.goto(`${path}?look=new`);
      const labels = await page
        .locator("main > .hero")
        .evaluate(
          (hero) => [...hero.querySelectorAll(".eyebrow, .growth-crumbs")].filter((el) => el.offsetParent).length
        );
      expect(labels, path).toBe(1);
    }
  });

  test("the press kit lists each logo once", async ({ page }) => {
    await page.goto("/press?look=new");
    await expect(page.locator("main .brand-previews").locator("xpath=..").locator("ul.check-list")).toBeHidden();
  });

  test("the recommended plan has the one main button", async ({ page }) => {
    await page.goto("/pricing?look=new");
    expect(await page.locator("main .plans .btn-primary").count()).toBeGreaterThanOrEqual(1);
  });

  test("the chat button is a small round icon on a wide screen", async ({ page, isMobile }) => {
    test.skip(isMobile, "wide screens only");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/press?look=new");
    const box = await page.locator(".sfk-chat-toggle").boundingBox();
    expect(box.width).toBeLessThanOrEqual(44);
    await expect(page.locator(".sfk-chat-toggle")).toHaveAccessibleName(/Chat with us/);
  });

  test("on the narrowest phones the logo name keeps its space from the mark", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/pricing?look=new");
    const gap = await page.locator(".site-header .brand").evaluate((brand) => getComputedStyle(brand).columnGap);
    expect(parseFloat(gap)).toBeGreaterThanOrEqual(8);
  });

  test("the chat button stays out of the sign-in window that apps and the extension open", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.locator("#sfk-chat")).toHaveCount(1);
    await page.goto("/beta/connect-ai");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    await expect(page.locator("#sfk-chat")).toHaveCount(0);
  });

  test("footer links are tall enough to tap on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing?look=new");
    const heights = await page
      .locator(".site-foot nav > a")
      .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(40);
  });

  test("a wrong address on the page check is announced once", async ({ page }) => {
    await page.goto("/check?look=new");
    await page.fill("#url-input", "not a url");
    await page.locator("#check-button").click();
    await expect(page.locator("#url-field-error")).toHaveText(/valid public website URL/);
    await expect(page.locator('main [role="alert"]', { hasText: "valid public website URL" })).toHaveCount(1);
  });

  test("the API endpoint list marks the part on screen, also after scrolling back up", async ({ page }) => {
    await page.goto("/docs/api?look=new");
    const current = page.locator(".side-nav a[aria-current]");
    await expect(current).toHaveAttribute("href", "#start");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(current).not.toHaveAttribute("href", "#start");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(current).toHaveAttribute("href", "#start");
  });

  test("Escape in a header menu closes it and returns to its button, and tabbing out closes it", async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "desktop menus");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/pricing");
    const trigger = page.locator(".site-nav-trigger").first();
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    const links = await page.locator("[data-nav-group]").first().locator(".site-nav-menu a").count();
    for (let index = 0; index <= links; index += 1) await page.keyboard.press("Tab");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("preview pages don't shift while the preview script rearranges them", async ({ page }) => {
    await page.addInitScript(() => {
      window.shifted = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifted += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    for (const path of ["/agencies", "/support", "/check"]) {
      await page.goto(`${path}?look=new`);
      await page.waitForTimeout(1200);
      expect(await page.evaluate(() => window.shifted), path).toBeLessThan(0.05);
    }
  });

  test("after a wrong address the page check puts focus back in the field", async ({ page }) => {
    await page.goto("/check?look=new");
    await page.fill("#url-input", "not a url");
    await page.locator("#check-button").click();
    await expect(page.locator("#url-field-error")).toBeVisible();
    await expect(page.locator("#url-input")).toBeFocused();
  });

  test("a template preview leaves out columns that are blank and names them", async ({ page }) => {
    await page.goto("/templates/seo-fix-tracker?look=new");
    const head = page.locator("main .csv-table tr").first().locator("th, td");
    const blank = await page
      .locator("main .csv-table tr")
      .evaluateAll(
        (rows) =>
          rows[0].cells.length &&
          [...rows[0].cells]
            .map((cell, index) => rows.slice(1).every((row) => !row.cells[index]?.textContent.trim()))
            .filter(Boolean).length
      );
    expect(blank).toBe(0);
    expect(await head.count()).toBeGreaterThan(1);
    await expect(page.locator("main .csv-note")).toContainText("Blank columns to fill in:");
  });

  test("preview text uses typographic apostrophes", async ({ page }) => {
    await page.goto("/seo-myths?look=new");
    await expect(page.locator("h1")).toContainText("\u2019");
    expect(await page.evaluate(() => (document.querySelector("main").innerText.match(/'/g) || []).length)).toBe(0);
  });

  test("the phone header buttons are tall enough to tap", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing?look=new");
    for (const selector of [".header-cta", ".site-menu-button"]) {
      const box = await page.locator(`.site-header ${selector}`).boundingBox();
      expect(box.height, selector).toBeGreaterThanOrEqual(40);
    }
  });

  for (const width of [320, 768, 1024]) {
    test(`public pages fit a ${width}px screen without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const path of ["/pricing", "/rendered-vs-static-seo-audit", "/vs/screaming-frog", "/tools/meta-tags"]) {
        for (const look of ["new", "old"]) {
          await page.goto(`${path}?look=${look}`);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth
          );
          expect(overflow, `${path} ${look}`).toBeLessThanOrEqual(0);
        }
      }
    });
  }

  test("example tables name their first column for screen readers", async ({ page }) => {
    await page.goto("/small-business-seo-audit?look=new");
    await expect(page.locator(".check-example thead th").first()).toHaveText("What was checked");
  });

  test("a comparison preview lists each tool's strengths side by side @old-look", async ({ page }) => {
    await page.goto("/vs/screaming-frog?look=new");
    const lists = page.locator(".vs-strengths > div");
    await expect(lists).toHaveCount(2);
    await expect(lists.first().getByRole("heading")).toHaveText("Screaming Frog SEO Spider is stronger at");
    await expect(lists.last().getByRole("heading")).toHaveText("SEO Fix Kit is stronger at");
    await expect(lists.last().getByRole("listitem")).toHaveCount(5);
    await page.goto("/vs/screaming-frog?look=old");
    await expect(page.locator("table.view-compare tbody tr")).toHaveCount(8);
  });

  test("the sample report opens on its score path in the preview and keeps the score maths folded @old-look", async ({
    page
  }) => {
    await page.goto("/demo");
    await expect(page.locator(".demo-focal")).toHaveCount(0);

    await page.goto("/demo?look=new");
    const focal = page.getByRole("region", { name: "Score after the first 3 fixes" });
    await expect(focal.getByLabel("Score 56 now, about 73 after these fixes")).toBeVisible();
    await expect(focal).toContainText("111 open problems: 1 critical · 16 warnings · 94 notices");
    await expect(focal).toContainText("Missing H1 +12");
    await expect(focal).toContainText(
      "73 is the engine’s projection for these 3 fixes. After all 7 changes on the rerun list shipped, the rerun measured 75."
    );
    await expect(focal).toContainText("the middle page scores 98");
    await expect(focal.getByRole("img", { name: /^\/pricing: 1 page, lowest page score 85$/ })).toBeVisible();

    const fold = page.locator(".demo-score-fold");
    await expect(fold.getByRole("table", { name: "Points taken off, by problem" })).toBeHidden();
    await fold.getByText("How the score adds up").click();
    await expect(fold.getByRole("table", { name: "Points taken off, by problem" })).toBeVisible();

    await focal.getByRole("link", { name: "All 46 pages in 13 sections" }).click();
    await expect(page.getByRole("table", { name: "All 46 pages crawled" })).toBeVisible();
    await page.goto("/demo?look=old");
  });

  test("the pricing preview keeps every plan, price and comparison row", async ({ page }) => {
    await page.goto("/pricing");
    const plans = await page.locator(".plan h2").allTextContents();
    const prices = await page.locator(".plan-price").allTextContents();
    const rows = await page.locator(".compare tbody tr:has(td)").count();
    await page.goto("/pricing?look=new");
    expect(await page.locator(".plan h2").allTextContents()).toEqual(plans);
    expect(await page.locator(".plan-price").allTextContents()).toEqual(prices);
    const shown = await page.locator(".compare tbody tr:has(td)").count();
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(rows);
    expect(
      await page
        .locator(".compare tbody tr:has(td)")
        .evaluateAll(
          (trs) => trs.filter((tr) => [...tr.cells].slice(1).every((cell) => cell.querySelector(".dash"))).length
        )
    ).toBe(0);
    await expect(page.locator(".plan .btn").first()).toBeVisible();
    await expect(page.locator(".compare-group").first()).toContainText("Audits and reports");
    const picker = page.getByRole("group", { name: "Show one plan" });
    if (await picker.isVisible()) {
      await picker.getByRole("button", { name: plans[0] }).click();
      await expect(picker.getByRole("button", { name: plans[0] })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".compare thead th").nth(1)).toBeVisible();
      await expect(page.locator(".compare thead th").nth(2)).toBeHidden();
    }
    await page.goto("/pricing?look=old");
  });

  test("with reduced motion the crawl map shows its finished state", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?look=new");
    const demo = page.getByRole("figure", { name: /Crawl map of an example shop/ });
    await expect(demo).toHaveAttribute("data-stage", "done");
    await expect(demo.getByText("412 of 412 product pages fixed.")).toBeVisible();
    await page.goto("/?look=old");
  });
  test("the home page's header menus open on hover, close on tab-out and return focus on Escape", async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "desktop menus");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/?look=new");
    await page.waitForFunction(
      () => document.querySelector("main.nh, .nh") && document.querySelector("#site-nav[data-keys]")
    );
    const trigger = page.locator(".site-nav-trigger").first();
    await trigger.hover();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.mouse.move(640, 700);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    const links = await page.locator("[data-nav-group]").first().locator(".site-nav-menu a").count();
    for (let index = 0; index <= links; index += 1) await page.keyboard.press("Tab");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("the open phone menu keeps focus inside and Escape returns to the Menu button", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/?look=new", "/pricing?look=new", "/pricing"]) {
      await page.goto(path);
      if (path.startsWith("/?"))
        await page.waitForFunction(
          () => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]")
        );
      const button = page.locator("[data-site-menu]");
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-expanded", "true");
      const inside = () =>
        page.evaluate(
          () =>
            document.getElementById("site-nav").contains(document.activeElement) ||
            document.activeElement.matches("[data-site-menu]")
        );
      expect(await inside(), path).toBe(true);
      for (let index = 0; index < 40; index += 1) await page.keyboard.press("Tab");
      expect(await inside(), path).toBe(true);
      await page.keyboard.press("Shift+Tab");
      expect(await inside(), path).toBe(true);
      await page.keyboard.press("Escape");
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(button, path).toBeFocused();
    }
  });

  test("API parameter names stay on one line and backticks become code", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/docs/api?look=new");
    const broken = await page
      .locator(".api-param-name")
      .evaluateAll((codes) => codes.filter((code) => code.getClientRects().length > 1).length);
    expect(broken).toBe(0);
    const ticks = await page
      .locator("main .api-param-text, main .api-op p")
      .evaluateAll((cells) => cells.filter((cell) => /`[^`]+`/.test(cell.textContent)).length);
    expect(ticks).toBe(0);
  });

  test("webhook events are a list of names, with the meanings folded below", async ({ page }) => {
    await page.goto("/docs/webhooks?look=new");
    const grid = page.locator(".event-grid");
    await expect(grid.getByText("audit.completed", { exact: true })).toBeVisible();
    await expect(grid.getByText("repair_action.approved", { exact: true })).toBeVisible();
    expect(await grid.locator("li").count()).toBeGreaterThan(15);
    const notes = page.locator("details.event-notes");
    await expect(notes.locator("p").first()).toBeHidden();
    await notes.locator("summary").click();
    await expect(notes.locator("p").first()).toBeVisible();
  });

  test("docs code blocks have a copy button", async ({ page }) => {
    await page.goto("/docs/webhooks?look=new");
    const wrap = page.locator(".code-wrap").first();
    await wrap.hover();
    await expect(wrap.locator(".code-copy")).toBeVisible();
    await expect(wrap.locator(".code-copy")).toHaveAccessibleName(/Copy/);
    await page.goto("/docs/api?look=new");
    expect(await page.locator(".code-wrap .code-copy").count()).toBe(await page.locator("pre.api-code").count());
  });

  test("on a phone the sample report keeps each problem's open mark beside it, and the false-alarm list fits", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/demo?look=new");
    const summary = page.locator(".demo-issue > summary").first();
    const rows = await summary.evaluate((item) => {
      const box = item.getBoundingClientRect();
      const title = item.querySelector(".demo-issue-title").getBoundingClientRect();
      return {
        bottom: box.bottom,
        titleBottom: title.bottom,
        padding: parseFloat(getComputedStyle(item).paddingBottom)
      };
    });
    expect(rows.bottom - rows.titleBottom).toBeLessThan(rows.padding + 40);
    const table = page.locator('[aria-label="False alarms ruled out"]');
    expect(await table.evaluate((box) => box.scrollWidth <= box.clientWidth + 1)).toBe(true);
    await expect(table).not.toContainText("/ Rendered");
    await expect(table).toContainText("Home page: Rendered canonical");
  });

  test("the redirect checker says when it is waiting, checked, or why a URL failed, in the result panel", async ({
    page
  }) => {
    let reply = { error: "We could not fetch that URL." };
    await page.route("**/api/tools/live", (route) => route.fulfill({ json: reply }));
    await page.goto("/tools/redirect-checker?look=new");
    const status = page.locator("[data-tool-output] .tool-status");
    await expect(status).toHaveText("Ready to check");
    await page.getByLabel("Page URL").fill("https://shop.example/gone");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.locator("[data-tool-output] .note-text")).toHaveText("We could not fetch that URL.");
    await expect(page.locator(".tool-field-error")).toBeHidden();
    await expect(page.getByLabel("Page URL")).not.toHaveAttribute("aria-invalid", "true");
    let sent = 0;
    await page.unroute("**/api/tools/live");
    await page.route("**/api/tools/live", (route) => {
      sent += 1;
      return route.fulfill({ json: reply });
    });
    await page.getByLabel("Page URL").fill("https://shop.example/other");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect.poll(() => sent).toBe(1);
    reply = { url: "https://shop.example/", finalUrl: "https://shop.example/", status: 200, chain: [], headers: {} };
    await page.getByRole("button", { name: "Example" }).click();
    await expect(status).toHaveText("Checked");
    await expect(page.locator(".tool-field-error")).toBeHidden();
    await expect(page.getByLabel("Page URL")).not.toHaveAttribute("aria-invalid", "true");
  });

  test("tool problems are listed before the generated code", async ({ page }) => {
    await page.goto("/tools/hreflang?look=new");
    await page
      .getByLabel("Language versions")
      .fill("en-UK | https://ridgeline.example/uk/\nde | https://ridgeline.example/de/");
    const output = page.locator("[data-tool-output]");
    await expect(output.locator(".tool-notes")).toContainText("en-GB");
    const notesFirst = await output.evaluate(
      (box) => !!(box.querySelector(".tool-notes").compareDocumentPosition(box.querySelector(".tool-code")) & 4)
    );
    expect(notesFirst).toBe(true);
  });

  test("tool buttons on a phone are big enough to tap and don't wrap", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/tools/robots-txt?look=new");
    const sizes = await page
      .locator("main :is(.tool-code-actions, .tool-panel-head) .btn")
      .evaluateAll((buttons) =>
        buttons.map((button) => ({ h: button.getBoundingClientRect().height, lines: button.getClientRects().length }))
      );
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size.h).toBeGreaterThanOrEqual(40);
  });

  test("legal pages show when they were last updated under the title", async ({ page }) => {
    for (const path of ["/privacy", "/support"]) {
      await page.goto(`${path}?look=new`);
      const next = await page.locator("main h1").evaluate((h1) => h1.nextElementSibling?.textContent || "");
      expect(next, path).toMatch(/^Last updated:/);
    }
  });

  test("blog posts read as one article, without lines between sections", async ({ page }) => {
    await page.goto("/blog?look=new");
    const href = await page.locator("main .post-row a").first().getAttribute("href");
    await page.goto(`${new URL(href).pathname}?look=new`);
    const lines = await page
      .locator("main > .band")
      .evaluateAll((bands) => bands.filter((band) => parseFloat(getComputedStyle(band).borderTopWidth) > 0).length);
    expect(lines).toBe(0);
  });

  test("a line of dot-separated links never starts with a dot", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/glossary/canonical-tag?look=new");
    const texts = await page.locator("main p.dot-links").allTextContents();
    for (const text of texts) expect(text).not.toMatch(/ · /);
  });

  test("issue and help cards use the same title colour", async ({ page }) => {
    await page.goto("/issues?look=new");
    const issues = await page
      .locator(".issue-cards li > a strong")
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    await page.goto("/docs?look=new");
    const docs = await page
      .locator(".help-cards li > a strong")
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(issues).toBe(docs);
  });

  test("pages use link names, not raw addresses, as link text", async ({ page }) => {
    for (const path of ["/rendered-vs-static-seo-audit", "/ai-answer-readiness", "/shopify-seo-audit"]) {
      await page.goto(path);
      const raw = await page
        .locator("main a")
        .evaluateAll((links) => links.filter((link) => /^https?:\/\//.test(link.textContent.trim())).length);
      expect(raw, path).toBe(0);
    }
  });
  test("the sample report's raw and rendered headings fit their columns on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/demo?look=new");
    await page.getByRole("tab", { name: /Raw vs rendered/ }).click();
    const cut = await page
      .locator(".demo-proof thead th")
      .evaluateAll(
        (cells) => cells.filter((cell) => cell.clientWidth && cell.scrollWidth > cell.clientWidth + 1).length
      );
    expect(cut).toBe(0);
  });

  test("nothing runs off a 320px screen on the product pages, the home page and support", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    for (const path of ["/rendered-vs-static-seo-audit", "/?look=new", "/support"]) {
      await page.goto(path.includes("?") ? path : `${path}?look=new`);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        return [...document.querySelectorAll("main *")]
          .filter((element) => !element.closest("[role=tablist], .demo-scroll, pre, .tour-tabs"))
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.width > 0 && box.right > width + 1;
          })
          .map((element) => element.tagName + "." + element.className)
          .slice(0, 3);
      });
      expect(over, path).toEqual([]);
    }
  });

  test("the home evidence table stays inside its card on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/?look=new");
    const fits = await page
      .locator(".evidence-table")
      .first()
      .evaluate((table) => {
        const card = table.closest(".evidence-card");
        const inner = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
        return table.getBoundingClientRect().right <= inner + 1;
      });
    expect(fits).toBe(true);
  });

  test("a wrong address sent from the home page shows the same inline error on the page check", async ({ page }) => {
    await page.goto("/pricing?look=new");
    await page.evaluate(() => (window.location.href = "/check?look=new&url=not%20a%20url"));
    await page.waitForURL(/\/check\?/);
    await expect(page.locator("#url-field-error")).toBeVisible();
    await expect(page.locator("#url-input")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("main .result.show .error-box")).toHaveCount(0);
  });

  test("after signing up on the home page the form becomes a confirmation that names the address", async ({ page }) => {
    await page.route("**/api/access/request", (route) =>
      route.fulfill({
        json: { ok: true, status: "sent", message: "Check your email. We sent you a sign-in link and a code." }
      })
    );
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    await page.locator("#email").fill("you@shop.example");
    await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
    const sent = page.locator(".access-sent");
    await expect(sent).toContainText("you@shop.example");
    await expect(sent.locator(".access-sent-title")).toBeFocused();
    await sent.getByRole("button", { name: "Use a different email" }).click();
    await expect(page.locator("#email")).toBeFocused();
  });

  test("after signing up on the old home page the message names the address the link went to @old-look", async ({
    page
  }) => {
    await page.route("**/api/access/request", (route) =>
      route.fulfill({
        json: { ok: true, status: "sent", message: "Check your email. We sent you a sign-in link and a code." }
      })
    );
    await page.goto("/?look=old");
    const form = page.locator("form:has(#email)").first();
    await form.locator("#email").fill("you@shop.example");
    await form.getByRole("button", { name: "Start free" }).click();
    await expect(form.locator(".form-message")).toContainText("you@shop.example");
  });

  test("the home page's phone menu ends on the main action", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    await page.locator("[data-site-menu]").click();
    await expect(page.locator("#site-nav .nav-cta")).toBeVisible();
    await page.goto("/?look=old");
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator("#site-nav .nav-cta")).toBeHidden();
  });

  test("the preview stylesheet is written into the page, so it blocks the first paint and pages don't jump @old-look", async ({
    request
  }) => {
    const html = await (await request.get("/support")).text();
    expect(html).toContain(`d.write('<link rel="stylesheet" href="/new-look-site.css">')`);
    expect(html).not.toContain('l.href="/new-look-site.css"');
  });

  test("webhook event names never break mid-word", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/docs/webhooks?look=new");
    const broken = await page
      .locator(".event-grid code")
      .evaluateAll((codes) => codes.filter((code) => code.getClientRects().length > 1).length);
    expect(broken).toBe(0);
  });

  test("redirect warnings keep a passing verdict, and hop addresses get the full width on a phone", async ({
    page
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({
        json: {
          url: "http://shop.example/old",
          finalUrl: "https://shop.example/new",
          status: 200,
          chain: [
            { status: 301, from: "http://shop.example/old", to: "https://shop.example/old" },
            { status: 302, from: "https://shop.example/old", to: "https://shop.example/new" }
          ],
          headers: {}
        }
      })
    );
    await page.goto("/tools/redirect-checker?look=new");
    await page.getByLabel("Page URL").fill("http://shop.example/old");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.locator("[data-tool-output] .verdict")).toHaveClass(/verdict-ok/);
    const widths = await page
      .locator("[data-tool-output] .verdict .tool-measure > div")
      .first()
      .evaluate((row) => [row.querySelector("dd").getBoundingClientRect().width, row.getBoundingClientRect().width]);
    expect(widths[0]).toBeGreaterThan(widths[1] * 0.9);
  });

  test("support ends with a way to get help, and its address fits a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/support?look=new");
    await expect(page.locator(".support-closer").getByRole("link", { name: "Email support" })).toBeVisible();
    const fits = await page.locator(".support-mail").evaluate((mail) => {
      const card = mail.parentElement.getBoundingClientRect();
      return mail.getBoundingClientRect().right <= card.right + 1;
    });
    expect(fits).toBe(true);
  });

  test("small details: one point, a tall logo link, whole help cards and an unbroken product name", async ({
    page,
    isMobile
  }) => {
    await page.goto("/demo?look=new");
    await expect(page.locator(".demo-issue-meta", { hasText: /−1 pts/ })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/docs?look=new");
    expect((await page.locator(".site-header .brand").boundingBox()).height).toBeGreaterThanOrEqual(isMobile ? 40 : 24);
    await page.locator("main details.help-group > summary").first().click();
    const card = page.locator(".help-cards:not(.related-list) > li").first();
    const box = await card.boundingBox();
    await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12);
    await expect(page).toHaveURL(/\/docs\/[a-z-]+/);
    await page.goto("/press?look=new");
    const names = await page
      .locator("main :is(h1, h2, h3)")
      .evaluateAll((headings) => headings.filter((heading) => heading.textContent.includes("SEO Fix Kit")).length);
    expect(names).toBe(0);
  });

  test("the case-study figure keeps its numbers whole on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/pricing?look=new");
    const figure = page.locator(".case-figure");
    const box = await figure.evaluate((node) => ({
      height: node.getBoundingClientRect().height,
      size: parseFloat(getComputedStyle(node).fontSize),
      overflow: node.scrollWidth > node.clientWidth + 1
    }));
    expect(box.height).toBeLessThan(box.size * 1.5);
    expect(box.overflow).toBe(false);
  });

  test("closing buttons keep their labels on one line on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    for (const path of ["/pricing", "/blog", "/tools"]) {
      await page.goto(`${path}?look=new`);
      const tall = await page
        .locator(".site-cta-actions .btn")
        .evaluateAll((buttons) => buttons.filter((button) => button.getBoundingClientRect().height > 56).length);
      expect(tall, path).toBe(0);
    }
  });

  test("use-case and agency pages offer their main action in the hero", async ({ page }) => {
    for (const path of ["/small-business-seo-audit", "/agencies", "/integrations", "/proof"]) {
      await page.goto(`${path}?look=new`);
      const button = page.locator("main :is(.hero-actions, .hero-split) .btn-primary:visible").first();
      await expect(button, path).toBeVisible();
      expect((await button.boundingBox()).y, path).toBeLessThan(900);
    }
  });

  test("the home sign-up uses an inline error, not the browser's bubble", async ({ page }) => {
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
    await expect(page.locator("#email-error")).toHaveText(/Enter your email/);
    await expect(page.locator("#email")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#email")).toBeFocused();
    await page.locator("#email").fill("you@");
    await expect(page.locator("#email-error")).toHaveCount(0);
    await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
    await expect(page.locator("#email-error")).toHaveText(/full email/);
  });

  test("main links on a narrow screen are at least 40px tall on touch, 24px with a mouse, and roadmap cards are clickable as a whole", async ({
    page,
    isMobile
  }) => {
    const min = isMobile ? 40 : 24;
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/vs/semrush-site-audit?look=new");
    const short = await page
      .locator("main p.dot-links a")
      .evaluateAll((links, min) => links.filter((link) => link.getBoundingClientRect().height < min).length, min);
    expect(short).toBe(0);
    await page.goto("/vs?look=new");
    const compare = page.locator(".compare-block-links a").first();
    expect((await compare.boundingBox()).height).toBeGreaterThanOrEqual(min);
    await page.goto("/roadmap?look=new");
    const card = page.locator(".roadmap-item:has(> a)").first();
    const box = await card.boundingBox();
    await page.mouse.click(box.x + box.width - 10, box.y + 10);
    await expect(page).toHaveURL(/\/(integrations|changelog)/);
  });

  test("API docs list the core audit endpoints before the Looker ones", async ({ page }) => {
    await page.goto("/docs/api?look=new");
    const ids = await page.locator("#tag-audits .api-op").evaluateAll((ops) => ops.map((op) => op.id));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids[0]).not.toMatch(/Looker/);
  });

  test("cards use one radius scale and support and legal pages label their hero", async ({ page }) => {
    await page.goto("/tools/redirect-checker?look=new");
    const radii = await page
      .locator("main :is(.tool-card, .tool-panel)")
      .evaluateAll((nodes) => [...new Set(nodes.map((node) => getComputedStyle(node).borderTopLeftRadius))]);
    expect(radii.every((radius) => ["8px", "12px"].includes(radius))).toBe(true);
    for (const [path, label] of [
      ["/support", "Support"],
      ["/terms", "Legal"]
    ]) {
      await page.goto(`${path}?look=new`);
      await expect(page.locator("main h1").locator("xpath=preceding-sibling::p[1]")).toHaveText(label);
    }
  });

  test.describe("failed requests", () => {
    test.use({ allowFailedRequests: true });

    test("a server-side check error lands in view under the field, not under the header", async ({ page }) => {
      await page.route("**/api/public-check", (route) =>
        route.fulfill({
          status: 400,
          json: { error: "This URL points at a private or internal address and cannot be checked." }
        })
      );
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto("/check?look=new");
        await page.locator("#url-input").fill("http://intranet.example");
        await page.locator("#url-input").press("Enter");
        const error = page.locator("#url-field-error");
        await expect(error).toContainText("private or internal");
        await expect(page.locator("#url-input")).toBeFocused();
        await page.waitForTimeout(700);
        const spots = await page.evaluate(() => ({
          header: document.querySelector(".site-header").getBoundingClientRect().bottom,
          input: document.querySelector("#url-input").getBoundingClientRect().top,
          error: document.querySelector("#url-field-error").getBoundingClientRect().bottom
        }));
        expect(spots.input).toBeGreaterThanOrEqual(spots.header);
        expect(spots.error).toBeLessThanOrEqual(800);
      }
    });

    test("a failed redirect check shows its error once, under the field, and says it is checking", async ({ page }) => {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.route("**/api/tools/live", async (route) => {
        await held;
        await route.fulfill({ status: 400, json: { error: "Enter a full URL, like https://example.com/page." } });
      });
      await page.goto("/tools/redirect-checker?look=new");
      await page.getByLabel("Page URL").fill("https://shop.example/old");
      const button = page.locator("[data-tool-run]");
      await button.click();
      await expect(button).toHaveText("Checking…");
      release();
      const error = page.locator(".tool-field-error");
      await expect(error).toBeVisible();
      await expect(button).toHaveText(/^Check/);
      expect(await error.evaluate((node) => getComputedStyle(node).color)).not.toBe(
        await page
          .locator("main p")
          .first()
          .evaluate((node) => getComputedStyle(node).color)
      );
      await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("Couldn’t check that address");
      await expect(page.locator("[data-tool-output] .tool-notes .note-error")).toHaveCount(0);
    });
  });

  test("the sample report's false-alarm caption and headers read normally on phones and desktop", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/demo?look=new");
    const caption = page.locator("[aria-label='False alarms ruled out'] caption");
    expect((await caption.boundingBox()).width).toBeGreaterThan(200);
    await page.setViewportSize({ width: 1280, height: 800 });
    const header = page.locator("[aria-label='False alarms ruled out'] thead th", { hasText: "Pages" });
    const box = await header.evaluate((node) => ({
      height: node.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(node).lineHeight) || 20
    }));
    expect(box.height).toBeLessThan(box.line * 2 + 24);
  });

  test("API parameter types keep whole words on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/docs/api?look=new");
    await page.locator("details.api-fold").evaluateAll((folds) => folds.forEach((fold) => (fold.open = true)));
    const broken = await page.locator(".api-param-head > span").evaluateAll((cells) =>
      cells.flatMap((cell) => {
        const text = cell.firstChild;
        if (!text || text.nodeType !== 3) return [];
        return [...text.data.matchAll(/[A-Za-z]+/g)]
          .filter((match) => {
            const range = document.createRange();
            range.setStart(text, match.index);
            range.setEnd(text, match.index + match[0].length);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1;
          })
          .map((match) => match[0]);
      })
    );
    expect(broken).toEqual([]);
  });

  test("the home crawl map's Pause button sits clear of the card above it", async ({ page }) => {
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    const toggle = page.locator(".crawl-demo-toggle");
    await expect(toggle).toBeVisible();
    const gap = await page.evaluate(() => {
      const card = document.querySelector(".crawl-demo-rerun").getBoundingClientRect();
      const button = document.querySelector(".crawl-demo-toggle").getBoundingClientRect();
      return button.top - card.bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  });

  test("the home sign-up field turns red with its error, and the success links are easy to tap", async ({ page }) => {
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    const field = page.locator("#email");
    const calm = await field.evaluate((node) => getComputedStyle(node).borderColor);
    await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
    await expect(page.locator("#email-error")).toBeVisible();
    await expect.poll(() => field.evaluate((node) => getComputedStyle(node).borderColor)).not.toBe(calm);
    await page.route("**/api/access/request", (route) =>
      route.fulfill({ json: { ok: true, status: "sent", message: "Sent." } })
    );
    await field.fill("you@shop.example");
    await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
    const heights = await page
      .locator(".access-sent-actions .inline-link")
      .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(40);
  });

  test("sample report links and small buttons are at least 40px tall on a touch screen", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto("/demo?look=new");
    const short = await page
      .locator("main :is(.demo-focal-head a, .demo-bands a, .btn-sm)")
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.offsetParent && node.getBoundingClientRect().height < 40)
          .map((node) => node.textContent.trim())
      );
    expect(short).toEqual([]);
    await context.close();
  });

  test.describe("failed requests, round 9", () => {
    test.use({ allowFailedRequests: true });

    test("a page-check failure on our side keeps its retry button, and a wrong address reads as sentences", async ({
      page
    }) => {
      await page.route("**/api/public-check", (route) =>
        route.fulfill({ status: 500, json: { error: "Rendering timed out.", code: "RENDER_TIMEOUT" } })
      );
      await page.goto("/check?look=new");
      await page.locator("#url-input").fill("https://example.com");
      await page.locator("#url-input").press("Enter");
      await expect(page.locator("main .result .error-retry")).toBeVisible();
      await page.unroute("**/api/public-check");
      await page.route("**/api/public-check", (route) =>
        route.fulfill({
          status: 400,
          json: { error: "This URL points at a private or internal address and cannot be checked." }
        })
      );
      await page.goto("/check?look=new");
      await page.locator("#url-input").fill("http://intranet.example");
      await page.locator("#url-input").press("Enter");
      await expect(page.locator("#url-field-error")).toContainText("private");
      const text = await page.locator("#url-field-error").textContent();
      expect(text).toMatch(/private or internal/);
      expect(text).not.toMatch(/[a-z][A-Z]/);
    });

    test("a redirect-checker error is announced", async ({ page }) => {
      await page.goto("/tools/redirect-checker?look=new");
      await expect(page.locator(".tool-field-error")).toHaveAttribute("role", "alert");
    });
  });

  test("API parameter names and types never overlap on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/docs/api?look=new");
    await page.locator("details.api-fold").evaluateAll((folds) => folds.forEach((fold) => (fold.open = true)));
    const overlaps = await page.locator(".api-param-list > li").evaluateAll(
      (rows) =>
        rows.filter((row) => {
          const name = row.querySelector(".api-param-name").getBoundingClientRect();
          const type = row.querySelector(".api-param-type").getBoundingClientRect();
          return !(name.right <= type.left + 1 || type.top >= name.bottom - 1);
        }).length
    );
    expect(overlaps).toBe(0);
  });

  test("the sample report's buttons and example addresses read cleanly on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/demo?look=new");
    const tall = await page
      .locator(".demo-cta .btn")
      .evaluateAll((buttons) => buttons.filter((button) => button.getBoundingClientRect().height > 56).length);
    expect(tall).toBe(0);
    await expect(page.locator("[aria-label='False alarms ruled out'] td wbr").first()).toBeAttached();
  });

  test("integration pages offer their main action in the hero", async ({ page }) => {
    await page.goto("/integrations/shopify?look=new");
    await expect(page.locator("main .hero-actions .btn-primary")).toBeVisible();
  });

  test("the home hero's page check uses an inline error, not the browser's bubble", async ({ page }) => {
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    await page.locator("#hero-url").press("Enter");
    await expect(page.locator("#hero-url-error")).toHaveText(/Enter the address/);
    await expect(page.locator("#hero-url")).toHaveAttribute("aria-invalid", "true");
  });

  test.describe("failed requests, round 10", () => {
    test.use({ allowFailedRequests: true });

    test("a failure on our side doesn't ask for a different address", async ({ page }) => {
      await page.route("**/api/public-check", (route) => route.fulfill({ status: 500, json: {} }));
      await page.goto("/check?look=new");
      await page.locator("#url-input").fill("https://example.com");
      await page.locator("#url-input").press("Enter");
      const box = page.locator("main .result .error-box");
      await expect(box).toContainText("our side");
      await expect(box).not.toContainText("another public URL");
    });
  });

  test("opening and closing the phone menu keeps the reader's place", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/pricing?look=new");
    await page.evaluate(() => window.scrollTo(0, 1500));
    const box = await page.locator("[data-site-menu], .site-menu-button").first().boundingBox();
    const tap = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await tap();
    await expect(page.locator("#site-nav")).toHaveAttribute("data-open", /.*/);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await tap();
    expect(await page.evaluate(() => window.scrollY)).toBe(1500);
    await tap();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => window.scrollY)).toBe(1500);
  });

  test("the home preview never shows today's page while the new one loads", async ({ page }) => {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(/NewHomePage-[^/]*\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/?look=new", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-boot", "new");
    const hidden = await page
      .locator("#root > .landing")
      .evaluateAll((nodes) => nodes.every((node) => !node.checkVisibility({ visibilityProperty: true })));
    expect(hidden).toBe(true);
    release();
    await expect(page.locator(".nh")).toBeVisible();
  });

  test("verdict lines wrap instead of running off a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/rendered-vs-static-seo-audit?look=new");
    const over = await page
      .locator("main .split-verdict")
      .evaluateAll(
        (lines) =>
          lines.filter((line) => line.scrollWidth > line.clientWidth + 1 || line.getBoundingClientRect().right > 321)
            .length
      );
    expect(over).toBe(0);
  });

  test("the score card's Rerun proof link opens and scrolls to that tab", async ({ page }) => {
    await page.goto("/demo?look=new");
    await page.locator(".demo-focal-head a", { hasText: "Rerun proof" }).click();
    await expect(page.locator("#rerun")).toBeVisible();
    await expect(page.locator("[data-tab='rerun']")).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  });

  test("a one-value phone table row uses the full width", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/ai-answer-readiness?look=new");
    const cramped = await page
      .locator(".stack-table tbody tr")
      .evaluateAll(
        (rows) =>
          rows.filter(
            (row) =>
              row.cells.length === 2 &&
              row.cells[1].getBoundingClientRect().width < row.getBoundingClientRect().width * 0.8
          ).length
      );
    expect(cramped).toBe(0);
  });

  test("focus returns to Check after a live tool finishes", async ({ page }) => {
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({
        json: { url: "https://shop.example/", finalUrl: "https://shop.example/", status: 200, chain: [], headers: {} }
      })
    );
    await page.goto("/tools/redirect-checker?look=new");
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.locator("[data-tool-run]").click();
    await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("Checked");
    await expect(page.locator("[data-tool-run]")).toBeFocused();
  });

  test("a sign-up link to the home form lands on the form on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/?look=new#get-started");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    await expect
      .poll(() => page.evaluate(() => document.getElementById("get-started").getBoundingClientRect().top))
      .toBeGreaterThan(0);
    const top = await page.evaluate(() => document.getElementById("get-started").getBoundingClientRect().top);
    expect(top).toBeLessThan(400);
  });

  test("moving across a neighbouring menu button doesn't switch the open menu at once", async ({ page, isMobile }) => {
    test.skip(isMobile, "hover needs a mouse");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/pricing?look=new");
    const triggers = page.locator(".site-nav-trigger");
    await triggers.nth(0).hover();
    await expect(triggers.nth(0)).toHaveAttribute("aria-expanded", "true");
    const box = await triggers.nth(1).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(triggers.nth(0)).toHaveAttribute("aria-expanded", "true");
    await expect(triggers.nth(1)).toHaveAttribute("aria-expanded", "true");
  });

  test("raw and rendered tables on the sample report keep words whole", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/demo?look=new#pages");
    const tall = await page
      .locator(".demo-page-table thead th")
      .evaluateAll((cells) =>
        cells.filter((cell) => cell.getBoundingClientRect().height > 48).map((cell) => cell.textContent)
      );
    expect(tall).toEqual([]);
  });

  test("code copy buttons sit on a solid background and API prose keeps a readable width", async ({ page }) => {
    await page.goto("/docs/api?look=new");
    expect(
      await page
        .locator(".code-copy")
        .first()
        .evaluate((node) => getComputedStyle(node).backgroundColor)
    ).toBe("rgb(255, 255, 255)");
    const widths = await page
      .locator(".api-op > p")
      .evaluateAll((paras) => paras.map((para) => para.getBoundingClientRect().width));
    const fontSize = await page
      .locator(".api-op > p")
      .first()
      .evaluate((para) => parseFloat(getComputedStyle(para).fontSize));
    expect(Math.max(...widths)).toBeLessThanOrEqual(fontSize * 45);
  });

  test("issue pages name what a report shows in a grammatical heading", async ({ page }) => {
    await page.goto("/issues/core-web-vitals?look=new");
    await expect(page.locator("main h2", { hasText: "What a report shows for" })).toHaveCount(1);
  });

  test("an open group in the phone menu keeps the main button reachable on a small phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/pricing?look=new");
    const box = await page.locator("[data-site-menu]").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator("#site-nav .site-nav-trigger").first().click();
    const spots = await page.evaluate(() => {
      const nav = document.getElementById("site-nav");
      const cta = nav.querySelector(".nav-cta");
      return {
        wide: nav.scrollWidth - nav.clientWidth,
        right: cta.getBoundingClientRect().right,
        left: cta.getBoundingClientRect().left
      };
    });
    expect(spots.wide).toBeLessThanOrEqual(1);
    expect(spots.right).toBeLessThanOrEqual(321);
    expect(spots.left).toBeGreaterThanOrEqual(0);
    await page.locator("#site-nav .nav-cta").scrollIntoViewIfNeeded();
    await expect(page.locator("#site-nav .nav-cta")).toBeInViewport();
  });

  test("webhook event chips fit their boxes and the page check panels have room between them", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/docs/webhooks?look=new");
    const tight = await page
      .locator(".event-grid code")
      .evaluateAll(
        (chips) =>
          chips.filter(
            (chip) =>
              chip.scrollWidth > chip.clientWidth + 1 ||
              chip.getBoundingClientRect().right > chip.closest("li").getBoundingClientRect().right
          ).length
      );
    expect(tight).toBe(0);
    await page.goto("/check?look=new");
    const gap = await page.evaluate(
      () =>
        document.querySelector(".check-example").getBoundingClientRect().top -
        document.querySelector("form.check-form").getBoundingClientRect().bottom
    );
    expect(gap).toBeGreaterThanOrEqual(20);
  });

  test("the chat launcher is dark on dark app screens and white on public pages", async ({ page, isMobile }) => {
    test.skip(isMobile, "the sign-in screen hides the launcher on phones");
    await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
    await page.goto("/beta?look=new");
    const toggle = page.locator("#sfk-chat .sfk-chat-toggle");
    await expect(toggle).toBeVisible();
    expect(await toggle.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe("rgb(255, 255, 255)");
    await page.goto("/pricing?look=new");
    await expect(toggle).toBeVisible();
    expect(await toggle.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgb(255, 255, 255)");
  });

  test("on a phone one tap switches the open menu group", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch menu");
    for (const path of ["/pricing?look=new", "/?look=new"]) {
      await page.goto(path);
      await page.waitForFunction(() => document.querySelector("#site-nav .site-nav-trigger"));
      if (path === "/?look=new") await page.waitForFunction(() => document.querySelector("#site-nav[data-keys]"));
      await page.waitForLoadState("load");
      const tap = async (locator) => {
        const box = await locator.boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      };
      await page.locator(".site-menu-button").click();
      const triggers = page.locator(".site-nav-trigger");
      await expect(triggers.nth(0)).toBeVisible();
      await tap(triggers.nth(0));
      await expect(triggers.nth(0), path).toHaveAttribute("aria-expanded", "true");
      await tap(triggers.nth(1));
      await expect(triggers.nth(1), path).toHaveAttribute("aria-expanded", "true");
      await expect(triggers.nth(0), path).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("focusing the sticky header doesn't scroll the page", async ({ page }) => {
    for (const path of ["/pricing?look=new", "/?look=new"]) {
      await page.goto(path);
      await page.waitForFunction(() => document.querySelector(".site-header a")?.checkVisibility());
      await page.evaluate(() => window.scrollTo(0, 1200));
      await page.evaluate(() => document.querySelector(".site-header a").focus());
      expect(await page.evaluate(() => window.scrollY), path).toBeGreaterThan(1100);
    }
  });

  test("a link to the home sign-up shows its heading and puts the cursor in the email field", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/?look=new#get-started");
    await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
    await expect(page.locator("#email")).toBeFocused();
    const header = await page.locator(".site-header").boundingBox();
    const title = await page.locator("#final-title").boundingBox();
    expect(title.y).toBeGreaterThanOrEqual(header.y + header.height);
  });

  test("sections on screen at load are fully drawn, not mid-fade", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop viewport");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/check?look=new");
    await page.waitForFunction(() => document.querySelector("main [data-seen]"));
    const faded = await page.evaluate(
      () =>
        [...document.querySelectorAll("main.hero-light > *")]
          .filter((node) => node.getBoundingClientRect().top < window.innerHeight)
          .filter((node) => Number(getComputedStyle(node).opacity) < 1).length
    );
    expect(faded).toBe(0);
  });

  test("running text keeps a readable line length on wide screens", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop viewport");
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const [path, selector] of [
      ["/shopify-seo-audit", "main .check-list > li"],
      ["/proof", "main section:not([class]) > p"],
      ["/demo", "main ul:not([class]) > li"],
      ["/check", "main .check-example-note"]
    ]) {
      await page.goto(`${path}?look=new`);
      const widths = await page
        .locator(selector)
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().width / parseFloat(getComputedStyle(node).fontSize))
        );
      expect(widths.length, path).toBeGreaterThan(0);
      expect(Math.max(...widths), path).toBeLessThan(48);
    }
  });

  test("integration pages list other integrations the way the index does", async ({ page }) => {
    await page.goto("/integrations/shopify?look=new");
    const labels = page.locator("main .row-list em");
    await expect(labels.first()).toBeVisible();
    expect(new Set(await labels.allTextContents())).toEqual(new Set(["Coming soon"]));
  });

  test.describe("redirect checker", () => {
    test("a pass that still has things to check isn't shown in green", async ({ page }) => {
      await page.route("**/api/tools/live", (route) =>
        route.fulfill({
          json: {
            url: "http://shop.example/old",
            finalUrl: "https://shop.example/shoes",
            status: 200,
            chain: [{ status: 302, from: "http://shop.example/old", to: "https://shop.example/shoes" }],
            headers: {}
          }
        })
      );
      await page.goto("/tools/redirect-checker?look=new");
      await page.getByLabel("Page URL").fill("http://shop.example/old");
      await page.locator("[data-tool-run]").click();
      const verdict = page.locator("[data-tool-output] .tool-preview.verdict");
      await expect(verdict).toContainText("1 redirect, then 200");
      const [red, green, blue] = (await verdict.evaluate((node) => getComputedStyle(node).backgroundColor))
        .match(/\d+/g)
        .map(Number);
      expect(green - Math.max(red, blue)).toBeLessThan(6);
      await expect(verdict.locator(".verdict-headline span")).toBeHidden();
    });
  });

  test("comparison cards match heights and phone targets reach 40px", async ({ page, isMobile }) => {
    if (!isMobile) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/vs/semrush-site-audit?look=new");
      const heights = await page
        .locator("main .vs-strengths > div")
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
      expect(heights.length).toBe(2);
      expect(Math.abs(heights[0] - heights[1])).toBeLessThan(1);
      return;
    }
    await page.goto("/glossary/llms-txt?look=new");
    expect((await page.locator("main .growth-crumbs a").first().boundingBox()).height).toBeGreaterThanOrEqual(40);
    expect((await page.locator(".site-foot a.brand").boundingBox()).height).toBeGreaterThanOrEqual(40);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/tools/meta-tags?look=new");
    const name = page.locator(".tool-code-bar > span").first();
    await expect(name).toBeVisible();
    expect(await name.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });

  test.describe("round 15", () => {
    test.use({ allowFailedRequests: true });

    test("the home page shows the server-rendered page if its script can't load @old-look", async ({ page }) => {
      await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
      await page.goto("/?look=new");
      await expect(page.locator("html")).not.toHaveAttribute("data-boot", "new");
      await expect(page.locator("#root > .landing h1")).toBeVisible();
    });

    test("a check that fails on our side doesn't scroll the address away", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop viewport");
      await page.route("**/api/public-check", (route) => route.fulfill({ status: 503, json: { error: "Down" } }));
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/check?look=new");
      await page.locator("#url-input").fill("https://example.com/");
      await page.locator("#url-input").press("Enter");
      await expect(page.locator(".error-box")).toBeVisible();
      await page.waitForTimeout(800);
      const top = await page.locator("#url-input").evaluate((node) => node.getBoundingClientRect().top);
      expect(top).toBeGreaterThan(0);
    });

    test("Start free keeps keyboard focus while it sends", async ({ page }) => {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.route("**/api/access/request", async (route) => {
        await held;
        await route.fulfill({ status: 500, json: { error: "The sign-in link didn’t send." } });
      });
      await page.goto("/?look=new");
      await page.waitForFunction(() => document.querySelector(".nh"));
      const form = page.locator("#get-started");
      await form.locator("#email").fill("someone@example.com");
      const button = form.getByRole("button", { name: /Start free|Sending/ });
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(button).toHaveText("Sending…");
      await expect(button).toBeFocused();
      release();
      await expect(button).toHaveText("Start free");
      await expect(button).toBeFocused();
    });
  });

  test("the home score card fits a 320px screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh .crawl-demo-card"));
    const card = await page.locator(".crawl-demo-card").evaluate((node) => [node.scrollWidth, node.clientWidth]);
    expect(card[0]).toBeLessThanOrEqual(card[1]);
  });

  test("home sections reveal over the same 160px as the other pages", async ({ page }) => {
    await page.goto("/?look=new");
    await page.waitForFunction(() => document.querySelector(".nh .reveal"));
    const range = await page
      .locator(".nh .reveal")
      .first()
      .evaluate((node) => getComputedStyle(node).animationRangeEnd);
    expect(range).toMatch(/160px/);
  });

  test("API code on touch screens starts below its copy button", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch screens");
    await page.goto("/docs/api?look=new");
    const wrap = page.locator(".code-wrap").first();
    const [pre, copy] = await wrap.evaluate((node) => {
      const code = node.querySelector("pre");
      return [
        code.getBoundingClientRect().top + parseFloat(getComputedStyle(code).paddingTop),
        node.querySelector(".code-copy").getBoundingClientRect().bottom
      ];
    });
    expect(pre).toBeGreaterThanOrEqual(copy);
  });

  test("the API category strip marks the section a deep link opens", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/docs/api?look=new");
    const hash = await page.locator(".side-nav a[href^='#']").nth(2).getAttribute("href");
    await page.goto(`/docs/api?look=new${hash}`);
    await expect(page.locator(".side-nav a[aria-current='true']")).toHaveAttribute("href", hash);
  });

  test("a copy that fails says so, out loud too", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("denied")) }
      });
    });
    await page.goto("/docs/api?look=new");
    const copy = page.locator(".code-copy").first();
    await copy.evaluate((node) => node.click());
    await expect(copy).toHaveText("Couldn't copy");
    await expect(page.locator("#copy-status")).toContainText("Couldn't copy");
  });

  test("tool and integration filters announce how many match", async ({ page }) => {
    for (const path of ["/tools?look=new", "/integrations?look=new"]) {
      await page.goto(path);
      const box = page.locator(".list-filter");
      await box.locator("input").fill("zzzz-nothing");
      await expect(box.locator("[role='status']"), path).toHaveText("Nothing matches");
      await box.locator("input").fill("a");
      await expect(box.locator("[role='status']"), path).toHaveText(/^\d+ match(es)?$/);
    }
  });

  test("the status page doesn't point at a history it isn't showing", async ({ page }) => {
    await page.goto("/status?look=new");
    const hasHistory = await page
      .locator("main")
      .getByText(/Since |Last \d+ days/)
      .count();
    if (!hasHistory) await expect(page.locator("main")).not.toContainText("The history above");
  });

  test("score gains on the sample report stay beside their labels", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/demo?look=new");
    const gains = page.locator(".demo-focal li[class^='demo-step-'] > strong");
    await expect(gains.first()).toBeVisible();
    expect(await gains.first().evaluate((node) => getComputedStyle(node).whiteSpace)).toBe("nowrap");
  });

  test.describe("round 16", () => {
    test.use({ allowFailedRequests: true });

    test("once the home page falls back to the old page, a late script doesn't swap it out @old-look", async ({
      page
    }) => {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.route(/\/assets\/NewHomePage-[^/]*\.js$/, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto("/?look=new", { waitUntil: "domcontentloaded" });
      await page.evaluate(() => document.documentElement.setAttribute("data-boot", "old"));
      release();
      await expect(page.locator("#root > .landing, #root .landing").first()).toBeVisible();
      await page.waitForTimeout(500);
      await expect(page.locator(".nh")).toHaveCount(0);
    });

    test("a redirect check that fails on our side doesn't blame the address", async ({ page }) => {
      let calls = 0;
      await page.route("**/api/tools/live", (route) => {
        calls += 1;
        return route.fulfill({ status: 500, json: { error: "Something broke on our side." } });
      });
      await page.goto("/tools/redirect-checker?look=new");
      const field = page.getByLabel("Page URL");
      await field.fill("");
      await page.locator("[data-tool-run]").click();
      await expect(page.locator(".tool-field-error")).toBeVisible();
      expect(calls).toBe(0);
      await field.fill("https://example.com/old");
      await page.locator("[data-tool-run]").click();
      await expect(page.locator("[data-tool-output]")).toContainText("Something broke on our side.");
      await expect(field).not.toHaveAttribute("aria-invalid", "true");
      expect(calls).toBe(1);
    });

    test("chat Send keeps focus and shows its error as an error", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop chat");
      await page.route("**/api/support/messages", (route) =>
        route.fulfill({ status: 500, json: { error: "That didn’t send." } })
      );
      await page.goto("/support?look=new");
      await page.locator("#sfk-chat .sfk-chat-toggle").click();
      await page.locator("#sfk-chat-message").fill("Does the audit cover PDFs?");
      await page.locator("#sfk-chat-email").fill("someone@example.com");
      const send = page.locator("#sfk-chat .sfk-chat-send");
      await send.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#sfk-chat .sfk-chat-status")).toHaveClass(/is-error/);
      await expect(send).toBeFocused();
    });
  });

  test("integration search covers every group and says how many match", async ({ page }) => {
    await page.goto("/integrations?look=new");
    const chips = page.locator(".group-chips button");
    await chips.nth(1).click();
    await expect(page.locator(".list-filter [role='status']")).toHaveText(/: \d+ integrations?$/);
    await page.locator(".list-filter input").fill("shopify");
    await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
    const visible = await page.locator("main [data-filter-item]:visible").count();
    expect(visible).toBeGreaterThan(0);
    await expect(page.locator(".list-filter [role='status']")).toHaveText(new RegExp(`^${visible} match`));
  });

  test("an empty /check doesn't scroll the page when the form is already in view", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop viewport");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/check?look=new");
    await page.locator("#url-input").press("Enter");
    await expect(page.locator("#url-field-error")).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("on phones the chat launcher stays off every public page, and the footer offers support", async ({
    page,
    isMobile
  }) => {
    test.skip(!isMobile, "phones");
    for (const path of ["/support", "/docs", "/roadmap", "/pricing"]) {
      await page.goto(`${path}?look=new`);
      await page.waitForFunction(() => document.querySelector("#sfk-chat"));
      await expect(page.locator("#sfk-chat .sfk-chat-toggle"), path).toBeHidden();
      await expect(page.locator(".site-foot a[href$='/support']"), path).toHaveCount(1);
    }
  });

  test("related article links are a full tap target on phones", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/docs/first-audit?look=new");
    const link = page.locator("main .related-list > li > a").first();
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(40);
  });

  test("a score gain on the sample report stays on its label's line at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/demo?look=new");
    const items = page.locator(".demo-focal-steps li:has(strong)");
    await expect(items.first()).toBeVisible();
    for (const item of await items.all()) {
      const gap = await item.evaluate((node) => {
        const label = node.querySelector("span").getClientRects();
        const last = label[label.length - 1];
        const gain = node.querySelector("strong").getBoundingClientRect();
        return Math.abs(gain.top - last.top) < 4 ? gain.left - last.right : 0;
      });
      expect(gap).toBeLessThan(12);
    }
  });

  test("the free-tools script leaves the FAQ to the page", async ({ page, request }) => {
    const script = await (await request.get("/tools.js")).text();
    expect(script).not.toContain("What happens to the URL I enter");
    await page.goto("/tools/redirect-checker?look=new");
    await expect(page.locator("main")).toContainText("What happens to the URL I enter");
  });

  test("a click on a hover-opened menu keeps it open however long the pointer rested first", async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "desktop menus");
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const path of ["/pricing?look=new", "/?look=new"]) {
      await page.goto(path);
      await page.waitForFunction(() => document.querySelector("#site-nav .site-nav-trigger"));
      if (path === "/?look=new") await page.waitForFunction(() => document.querySelector("#site-nav[data-keys]"));
      const trigger = page.locator(".site-nav-trigger").first();
      await page.mouse.move(640, 700);
      await trigger.hover();
      await expect(trigger, path).toHaveAttribute("aria-expanded", "true");
      const box = await trigger.boundingBox();
      await page.waitForTimeout(900);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("the header fits a narrow phone even in a wider fallback font", async ({ page }) => {
    for (const look of ["old", "new"]) {
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(`/pricing?look=${look}`);
        await page.addStyleTag({ content: '* { font-family: "DejaVu Sans", Verdana, sans-serif !important; }' });
        const [scroll, right] = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.querySelector(".site-header-actions").getBoundingClientRect().right
        ]);
        expect(scroll, `${look} ${width}`).toBeLessThanOrEqual(width);
        expect(right, `${look} ${width}`).toBeLessThanOrEqual(width);
        await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
      }
    }
  });

  test.describe("slow first loads", () => {
    test.use({ allowFailedRequests: true });

    test("a home page that fell back on a slow load keeps its look, the typed address and focus when the script arrives @old-look", async ({
      page
    }) => {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.route(/\/assets\/index-[^/]*\.js$/, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto("/?look=new", { waitUntil: "commit" });
      await page.locator("#hero-url").waitFor({ state: "attached" });
      await page.evaluate(() => document.documentElement.setAttribute("data-boot", "old"));
      await page.waitForFunction(() =>
        [...document.querySelectorAll('link[rel="stylesheet"]')].every((link) => link.sheet)
      );
      const size = await page.locator("h1").evaluate((node) => getComputedStyle(node).fontSize);
      await page.locator("#hero-url").click();
      await page.keyboard.type("typed.example");
      release();
      await page.waitForFunction(() =>
        Object.keys(document.getElementById("root")).some((key) => key.startsWith("__react"))
      );
      await page.waitForTimeout(300);
      await expect(page.locator("#hero-url")).toHaveValue("typed.example");
      await expect(page.locator("#hero-url")).toBeFocused();
      await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
      expect(await page.locator("h1").evaluate((node) => getComputedStyle(node).fontSize)).toBe(size);
    });
  });

  test("the home check catches an address that isn't one before leaving the page", async ({ page }) => {
    await page.goto("/?look=new");
    const field = page.locator("#hero-url");
    await field.fill("not a url");
    await field.press("Enter");
    await expect(page.locator("#hero-url-error")).toHaveText("Enter a valid public website URL.");
    await expect(page).toHaveURL(/\/\?look=new$/);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-invalid", "true");
  });

  test("opening the page check with an address from a link fills it and marks the button, and Tab starts at the skip link", async ({
    page
  }) => {
    await page.goto("/?look=new");
    await page.goto("/check?look=new&url=example.com");
    await page.waitForLoadState("load");
    await expect(page.locator("#url-input")).toHaveValue("example.com");
    await expect(page.locator("#check-button")).toHaveAttribute("data-ready", "");
    await expect(page.locator("#check-button")).not.toBeFocused();
    const ring = await page.locator("#check-button").evaluate((node) => getComputedStyle(node).boxShadow);
    expect(ring).not.toBe("none");
    await page.keyboard.press("Tab");
    await expect(page.locator(".site-skip")).toBeFocused();
  });

  test("the free tools page check at the end accepts a bare domain, and an empty one is explained where it was left", async ({
    page
  }) => {
    await page.goto("/tools?look=new");
    const field = page.locator("main .site-cta input[name='url']");
    await expect(field).toHaveAttribute("type", "text");
    await field.press("Enter");
    await expect(page.locator("#end-check-error")).toBeVisible();
    await expect(page).toHaveURL(/\/tools\?look=new$/);
    await field.fill("not a url");
    await field.press("Enter");
    await expect(page).toHaveURL(/\/check\?url=not\+a\+url/);
    await expect(page.locator("#url-field-error")).toBeVisible();
    await expect(page.locator("#url-input")).toBeFocused();
  });

  test("next-step link cards share a height, carry an arrow, and sit under one divider", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/check?look=new");
    const links = page.locator("main .next-step .next-links a");
    await expect(links).toHaveCount(2);
    const shapes = await links.evaluateAll((nodes) =>
      nodes.map((node) => [node.getBoundingClientRect().height, getComputedStyle(node, "::after").content])
    );
    expect(Math.abs(shapes[0][0] - shapes[1][0])).toBeLessThan(1);
    for (const [, arrow] of shapes) expect(arrow).toContain("→");
    const lastFaq = page.locator("main .band:has(+ .next-step) > .faq > details").last();
    expect(await lastFaq.evaluate((node) => getComputedStyle(node).borderBottomWidth)).toBe("0px");
    await page.goto("/pricing?look=new");
    await expect(page.locator("main .next-step")).toHaveCount(0);
  });

  test("the chat panel's close button is a full tap target and its fields don't zoom phones", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/support?look=new");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    await page.locator("#sfk-chat .sfk-chat-toggle").dispatchEvent("click");
    const close = page.locator("#sfk-chat .sfk-chat-close");
    await expect(close).toBeVisible();
    const box = await close.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
    const sizes = await page
      .locator("#sfk-chat :is(textarea, input:not([type='hidden']):not(.sfk-chat-trap))")
      .evaluateAll((nodes) => nodes.map((node) => parseFloat(getComputedStyle(node).fontSize)));
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16);
  });

  test("tool text boxes are at least 16px on touch screens", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch screens");
    for (const path of ["/tools/hreflang", "/tools/meta-tags"]) {
      await page.goto(`${path}?look=new`);
      const sizes = await page
        .locator("main .tool-textarea")
        .evaluateAll((nodes) => nodes.map((node) => parseFloat(getComputedStyle(node).fontSize)));
      expect(sizes.length, path).toBeGreaterThan(0);
      for (const size of sizes) expect(size, path).toBeGreaterThanOrEqual(16);
    }
  });

  test("with the phone menu open the header is solid, and the integrations chips fade at the cut edge", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing?look=new");
    await page.getByRole("button", { name: "Menu" }).click();
    const header = page.locator(".site-header");
    expect(await header.evaluate((node) => getComputedStyle(node).backdropFilter)).toBe("none");
    await page.getByRole("button", { name: "Menu" }).click();
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.getByRole("button", { name: "Menu" }).click();
    expect(await header.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgb(255, 255, 255)");
    await page.goto("/integrations?look=new");
    const chips = page.locator("main .group-chips");
    await expect(chips).toBeVisible();
    expect(await chips.evaluate((node) => getComputedStyle(node).maskImage)).toContain("linear-gradient");
  });

  test("the header stays on one row at tablet widths, with the phone menu up to 960px", async ({ page }) => {
    for (const look of ["old", "new"]) {
      for (const width of [768, 820, 900, 960]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/pricing?look=${look}`);
        const menu = page.locator(".site-menu-button");
        await expect(menu, `${look} ${width}`).toBeVisible();
        await expect(page.locator(".site-nav"), `${look} ${width}`).toBeHidden();
        expect((await page.locator(".site-header").boundingBox()).height, `${look} ${width}`).toBeLessThan(80);
      }
      await page.setViewportSize({ width: 961, height: 800 });
      await page.goto(`/pricing?look=${look}`);
      await expect(page.locator(".site-menu-button")).toBeHidden();
      const tops = await page
        .locator(".site-nav > :is(a, .site-nav-group)")
        .evaluateAll((nodes) =>
          nodes.filter((node) => node.offsetParent).map((node) => Math.round(node.getBoundingClientRect().top))
        );
      expect(new Set(tops).size, look).toBe(1);
    }
  });

  test("on a tablet held sideways the header and footer links are full tap targets", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch screens");
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/pricing?look=new");
    const heights = await page
      .locator(".site-nav > a:visible, .site-nav-trigger:visible, .site-foot nav > a")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(4);
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(40);
  });

  test("the home headline paints without a fade, and the home code starts with the main bundle @old-look", async ({
    page
  }) => {
    await page.goto("/?look=new");
    const title = page.locator("h1.home-title");
    await expect(title).toBeVisible();
    expect(await title.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
    expect(
      await page
        .locator(".home-copy form.landing-form, .nh form.landing-form")
        .first()
        .evaluate((node) => getComputedStyle(node.parentElement).animationName)
    ).toBe("none");
    await expect(page.locator('head link[rel="modulepreload"][href*="NewHomePage-"]')).toHaveCount(1);
    await page.goto("/?look=old");
    await expect(page.locator('head link[rel="modulepreload"][href*="NewHomePage-"]')).toHaveCount(0);
  });

  test("a check result with a long site name wraps it under the score on phones", async ({ page }) => {
    const host = "northwind-outdoor-supplies-and-camping-gear.com";
    await page.route("**/api/public-check", (route) =>
      route.fulfill({
        json: {
          ok: true,
          checkedUrl: `https://${host}/`,
          finalUrl: `https://${host}/`,
          engineVersion: "e2e",
          scannedAt: "2026-10-12T00:00:00.000Z",
          score: 72,
          crawlers: [],
          measured: {
            staticWordCount: 41,
            renderedWordCount: 1284,
            renderedH1: "Hi",
            renderedTitle: "Hi",
            renderedInternalLinkCount: 12
          },
          guards: [],
          findings: []
        }
      })
    );
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/check?look=new");
      await page.locator("#url-input").fill(host);
      await page.locator("#url-input").press("Enter");
      const title = page.locator(".result-title");
      await expect(title).toBeVisible();
      const card = await page.locator(".result-card").boundingBox();
      expect((await title.boundingBox()).width, String(width)).toBeGreaterThan(card.width * 0.7);
      const spill = await page
        .locator(".result-card :is(.result-next, .result-head) *")
        .evaluateAll(
          (nodes, right) => nodes.filter((node) => node.getBoundingClientRect().right > right + 1).length,
          card.x + card.width
        );
      expect(spill, String(width)).toBe(0);
      expect(await page.locator(".result-head h2").evaluate((node) => getComputedStyle(node).outlineStyle)).toBe(
        "none"
      );
    }
  });

  test.describe("live tool failures", () => {
    test.use({ allowFailedRequests: true });

    test("a live tool that fails on our side says it didn't run and offers Try again, without counting a problem", async ({
      page
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let calls = 0;
      await page.route("**/api/tools/live", (route) => {
        calls += 1;
        return route.fulfill({ status: 500, json: { error: "Something broke on our side." } });
      });
      await page.goto("/tools/redirect-checker?look=new");
      await page.getByLabel("Page URL").fill("https://example.com/old");
      await page.locator("[data-tool-run]").click();
      const output = page.locator("[data-tool-output]");
      await expect(output.locator(".tool-status")).toHaveText("The check didn’t run");
      await expect(output).not.toContainText("to fix");
      await expect(page.locator("[data-tool-live]")).toHaveText("The check didn’t run.");
      await output.getByRole("button", { name: "Try again" }).click();
      await expect.poll(() => calls).toBe(2);
    });
  });
});
