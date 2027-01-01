import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";
import { accountErrorMessage, clip, fitEmail, shortDate, shortEmail } from "../extension/account.js";
import { pageChecks } from "../extension/checks.js";
import { WORDPRESS_PLUGIN_PHP } from "../shared/fix-apply/wordpress-plugin.js";
import { app } from "../worker/index.js";
import { plainPageHtml } from "../worker/lib/plain-page.js";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the extension writes dates like the app, never cuts a word in half and never shows a raw fetch error", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  assert.equal(shortDate("2026-12-23T08:00:00Z", now), "23 Dec");
  assert.equal(shortDate("2025-03-04T08:00:00Z", now), "4 Mar 2025");
  assert.equal(shortDate("", now), "");
  assert.equal(shortDate("nonsense", now), "");

  const long =
    "Bing and Copilot (Bingbot), ChatGPT search (OAI-SearchBot), Claude search (Claude-SearchBot), Gemini grounding";
  assert.equal(clip(long, 300), long);
  const cut = clip(long, 60);
  assert.ok(cut.length <= 60 && cut.endsWith("…"));
  assert.ok(long.startsWith(cut.slice(0, -1)), "clips at a word boundary");
  assert.doesNotMatch(cut, /[\s,(]…$/);

  assert.match(accountErrorMessage(new TypeError("Failed to fetch")), /Can't reach SEO Fix Kit/);
  assert.match(accountErrorMessage({ status: 503 }), /didn't answer/);
  assert.match(accountErrorMessage({ status: 429 }), /Wait a minute/);
  assert.equal(accountErrorMessage({ status: 400, message: "Open a web page first." }), "Open a web page first.");
  assert.match(accountErrorMessage({ status: 503 }, false), /Check your connection/);
});

test("the extension's page checks count in whole sentences: one link is, two links are", () => {
  const facts = {
    url: "https://acme.example/",
    title: "Acme widgets for small workshops",
    titleCount: 1,
    description: null,
    descriptionCount: 0,
    robots: "",
    xRobotsTag: "",
    robotsTxt: null,
    canonical: "",
    canonicalCount: 0,
    lang: "en",
    viewport: true,
    h1: ["Widgets"],
    h2Count: 2,
    hreflang: [],
    ogTitle: "a",
    ogImage: "b",
    schemaTypes: [],
    schemaErrors: 1,
    words: 400,
    links: 4,
    internalLinks: 4,
    nofollowInternal: 1,
    images: 2,
    imagesWithoutAlt: 1
  };
  const labels = pageChecks(facts).map((check) => check.label);
  assert.ok(labels.includes("1 internal link is nofollow"));
  assert.ok(labels.includes("1 of 2 images has no alt text"));
  assert.ok(labels.includes("1 structured data block isn't valid JSON"));
  const more = pageChecks({ ...facts, nofollowInternal: 3, imagesWithoutAlt: 2, schemaErrors: 2 }).map((c) => c.label);
  assert.ok(more.includes("3 internal links are nofollow"));
  assert.ok(more.includes("2 of 2 images have no alt text"));
  assert.ok(more.includes("2 structured data blocks aren't valid JSON"));
  assert.ok(pageChecks({ ...facts, images: 1 }).some((c) => c.label === "The only image has no alt text"));
});

test("a long email is cut in the middle, keeps its @domain whole while the name can spare it, then cuts the domain before the name drops under 12", () => {
  const email = "dana.okonkwo-hargreaves-whitfield-lee@northwind-digital-agency.co";
  assert.equal(shortEmail(email, 16), "dana.okonkwo-har…@northwind-digital-agency.co");
  assert.equal(shortEmail(email, 12, 16), "dana.okonkwo…@northwind….co", "the domain ends on a whole word");
  assert.equal(shortEmail(email, 12, 22), "dana.okonkwo…@northwind-digital….co");
  assert.equal(
    shortEmail("dana@northwinddigitalagency.co", 12, 18),
    "dana@northwinddigita….co",
    "no word boundary close by"
  );
  assert.equal(shortEmail("short@acme.example", 12), "short@acme.example");
  assert.equal(shortEmail("no-at-sign-at-all-here", 8), "no-at-si…");
  assert.equal(
    fitEmail(email, () => true),
    email
  );
  assert.equal(
    fitEmail(email, (text) => text.length <= 44),
    "dana.okonkwo-ha…@northwind-digital-agency.co"
  );
  assert.equal(
    fitEmail(email, (text) => text.length <= 37),
    "dana.okonkwo…@northwind-digital….co",
    "a long domain gives way before the name drops under 12 characters"
  );
  assert.equal(
    fitEmail(email, (text) => text.length <= 30),
    "dana.okonkwo…@northwind….co"
  );
  for (const max of [12, 20, 28, 36, 44, 52, 60]) {
    const fitted = fitEmail(email, (text) => text.length <= max);
    assert.ok(fitted.length <= max, `${max}: ${fitted}`);
    assert.doesNotMatch(fitted, /…\s|\s…/, "no gap beside the ellipsis");
    assert.ok(fitted.includes("@"), `the @ stays: ${fitted}`);
  }
});

const AUDITED_AT = `${new Date().getUTCFullYear()}-01-01T09:00:00Z`;
const POPUP_FILES = ["popup.html", "popup.css", "popup.js", "account.js", "checks.js", "collect.js", "chrome-ai.js"];

async function openPopup(browser, { token, page: answer }) {
  const page = await browser.newPage({ viewport: { width: 380, height: 600 } });
  await page.route("https://ext.test/**", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!POPUP_FILES.includes(name)) return route.fulfill({ status: 404, body: "" });
    const type = name.endsWith(".html") ? "text/html" : name.endsWith(".css") ? "text/css" : "text/javascript";
    return route.fulfill({ contentType: type, body: read(`extension/${name}`) });
  });
  await page.route("https://seofixkit.com/api/extension/**", answer);
  await page.addInitScript((saved) => {
    window.chrome = {
      runtime: { id: "ext", sendMessage: () => new Promise(() => {}), onMessage: { addListener() {} } },
      tabs: { query: async () => [{ id: 1, url: "https://acme.example/shoes" }] },
      scripting: {
        executeScript: async () => [
          {
            result: {
              url: "https://acme.example/shoes",
              title: "Trail running shoes for wide feet | Acme",
              titleCount: 1,
              description:
                "Wide-fit trail shoes with a grippy sole and free returns, in sizes 6 to 14, shipped in two days.",
              descriptionCount: 1,
              robots: "",
              xRobotsTag: "",
              robotsTxt: null,
              canonical: "https://acme.example/shoes",
              canonicalCount: 1,
              lang: "en",
              viewport: true,
              h1: ["Shoes"],
              h2Count: 2,
              hreflang: [],
              ogTitle: "a",
              ogImage: "b",
              schemaTypes: ["Product"],
              schemaErrors: 0,
              words: 600,
              links: 3,
              internalLinks: 3,
              nofollowInternal: 0,
              images: 1,
              imagesWithoutAlt: 0
            }
          }
        ]
      },
      storage: {
        local: {
          get: async () => (saved ? { token: saved } : {}),
          remove: async () => {}
        }
      }
    };
  }, token);
  await page.goto("https://ext.test/popup.html");
  return page;
}

test("the popup has one main button, puts the signed-in account first and recovers from a lost connection", async () => {
  const browser = await chromium.launch();
  try {
    let calls = 0;
    const page = await openPopup(browser, {
      token: "sfk_ext_token",
      page: (route) => {
        calls += 1;
        if (calls === 1) return route.abort("internetdisconnected");
        return route.fulfill({
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({
            ok: true,
            account: { email: "owner@acme.example" },
            audited: true,
            locked: false,
            report: { id: "r1", url: "https://seofixkit.com/beta/reports/r1", auditedAt: AUDITED_AT },
            findings: [{ id: "f1", title: "Missing meta description", severity: "critical", assignee: null }],
            problems: 1,
            assignee: null,
            clicks: { status: "plan" },
            fixes: []
          })
        });
      }
    });
    const alert = page.getByRole("alert");
    await alert.waitFor();
    assert.match(await alert.textContent(), /Can't reach SEO Fix Kit/);
    assert.doesNotMatch(await page.locator("body").textContent(), /Failed to fetch/);
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("1 open problem in your 1 Jan full audit").waitFor();

    const order = await page.evaluate(() =>
      [...document.querySelectorAll("#view > *")]
        .filter((node) => !node.hidden)
        .map((node) => node.id || node.className)
    );
    assert.ok(order.indexOf("account") < order.indexOf("checks"), `the account comes before the live checks: ${order}`);
    assert.equal(await page.locator(".button.primary").count(), 1, "one main button");
    assert.equal(
      await page.getByRole("link", { name: "Open report" }).getAttribute("href"),
      "https://seofixkit.com/beta/reports/r1"
    );
    assert.equal(await page.locator("#account-title").textContent(), "Your last full audit");
    const sub = await page.locator(".account-sub").first().textContent();
    assert.doesNotMatch(sub, /paid plan/, "a plan upsell isn't a fact about the page");
    assert.match(await page.locator(".account-who").textContent(), /Signed in as owner@acme\.example/);
  } finally {
    await browser.close();
  }
});

const LONG_EMAIL = "owner-with-a-really-very-long-address@acme-widgets-example.com";

function answerWith(body) {
  return (route) =>
    route.fulfill({
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ ok: true, account: { email: LONG_EMAIL }, audited: true, ...body })
    });
}

async function overflowing(page) {
  return page.evaluate(() => {
    const card = document.querySelector(".account-card").getBoundingClientRect();
    const out = [...document.querySelectorAll("#view *")]
      .filter((node) => node.getClientRects().length && !node.closest(".sr-only"))
      .filter((node) => node.getBoundingClientRect().right > card.right + 0.5)
      .map((node) => node.className || node.tagName);
    return { cardWidth: card.width, out, docWider: document.documentElement.scrollWidth > window.innerWidth };
  });
}

test("a long account email never widens the popup: the name keeps 12 letters, the domain keeps its start and TLD, and Disconnect stays in view", async () => {
  assert.ok(LONG_EMAIL.length >= 60);
  const browser = await chromium.launch();
  try {
    const page = await openPopup(browser, {
      token: "sfk_ext_token",
      page: answerWith({
        locked: false,
        report: { id: "r1", url: "https://seofixkit.com/beta/reports/r1", auditedAt: AUDITED_AT },
        findings: [
          {
            id: "f1",
            title: "Page is set to noindex but appears in the sitemap and gets internal links from 14 pages",
            severity: "critical",
            assignee: { email: "dana@acme.example", name: "" }
          },
          ...Array.from({ length: 6 }, (_, i) => ({
            id: `w${i}`,
            title: `Warning ${i + 1}`,
            severity: i === 0 ? "notice" : "warning",
            assignee: null
          }))
        ],
        problems: 9,
        assignee: { email: "dana@acme.example", name: "Dana", problems: 1 },
        clicks: { status: "ready", clicks: 1234 },
        fixes: [{ id: "x1", label: "Title", before: "Acme", value: "Acme Widgets | ".repeat(8) }]
      })
    });
    await page.getByRole("button", { name: "Disconnect" }).waitFor();
    const layout = await overflowing(page);
    assert.equal(layout.cardWidth, 348, "the card keeps the popup's width");
    assert.deepEqual(layout.out, [], "nothing sticks out of the account card");
    assert.equal(layout.docWider, false);
    const email = page.locator(".account-email");
    assert.equal(await email.getAttribute("title"), LONG_EMAIL);
    assert.equal(await email.locator(".sr-only").textContent(), `Signed in as ${LONG_EMAIL}`);
    const shown = page.locator(".account-email-text");
    const text = await shown.textContent();
    assert.match(
      text,
      /^owner-with-a[^…@]*…@acme-widgets[^@…]*(…\.com|-example\.com)$/,
      `at least 12 letters of the name, the domain's start and its TLD: ${text}`
    );
    assert.ok(
      await shown.evaluate((node) => node.scrollWidth <= node.clientWidth),
      "the cut text fits, so the browser adds no ellipsis of its own and no gap after ours"
    );
    const findingIcons = await page
      .locator("#account .check")
      .evaluateAll((rows) => rows.map((row) => [row.className, getComputedStyle(row).getPropertyValue("--glyph")]));
    const notice = findingIcons.find(([name]) => name.includes("notice"));
    const warn = findingIcons.find(([name]) => name.includes("warn"));
    assert.ok(notice && warn, `a notice and a warning both show: ${findingIcons.map(([n]) => n)}`);
    assert.match(notice[1], /M8 0a8 8 0 1 1 0 16/, "a notice gets the round info icon");
    assert.notEqual(notice[1], warn[1], "a notice never wears the warning triangle");
    assert.match(await page.locator("#account .check.notice .sr-only").textContent(), /^Notice: /);
    const gap = await page.evaluate(() => {
      const summary = document.querySelector(".summary").getBoundingClientRect();
      const checks = document.getElementById("checks").getBoundingClientRect();
      const account = document.getElementById("account").getBoundingClientRect();
      return { gap: checks.top - summary.bottom, accountFirst: account.bottom <= summary.top };
    });
    assert.ok(gap.gap >= 0 && gap.gap < 40, `the live-check summary sits right above its list: ${gap.gap}px`);
    assert.ok(gap.accountFirst, "the account still comes first");
    assert.ok(await page.getByRole("button", { name: "Disconnect" }).isVisible());

    assert.match(
      await page.locator("#status").textContent(),
      /^Live check: (this page looks good|\d+ things? to fix right now)$/
    );
    assert.match(await page.locator("#summary-detail").textContent(), /^This tab, just now/);
    assert.equal(await page.locator(".account-stat").textContent(), "9 open problems in your 1 Jan full audit");
    assert.match(await page.locator(".account-note").textContent(), /more checks than the live check/);
    assert.equal(await page.locator(".account-more").textContent(), "3 more in the report");
    const body = await page.locator("#account").textContent();
    assert.match(body, /Assigned to Dana/);
    assert.doesNotMatch(body, /Assigned to dana/, "one person, one spelling");
  } finally {
    await browser.close();
  }
});

test("the locked popup names its audit once and still fits a long email", async () => {
  const browser = await chromium.launch();
  try {
    const page = await openPopup(browser, {
      token: "sfk_ext_token",
      page: answerWith({
        locked: true,
        problems: 4,
        upgradeUrl: "https://seofixkit.com/pricing",
        report: { id: "r1", url: "https://seofixkit.com/beta/reports/r1", auditedAt: AUDITED_AT }
      })
    });
    await page.getByRole("button", { name: "Disconnect" }).waitFor();
    assert.deepEqual((await overflowing(page)).out, []);
    const text = await page.locator("#account").textContent();
    assert.match(text, /4 problems in your 1 Jan audit/);
    assert.equal(text.match(/audit/gi).length, 2, `"audit" in the heading and the count only: ${text}`);
  } finally {
    await browser.close();
  }
});

test("the toolbar icons are rounded tiles with the logo's 3x3 pattern, drawn on whole pixels", async () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [size, file] of Object.entries(manifest.action.default_icon)) {
      const png = readFileSync(new URL(`../extension/${file}`, import.meta.url)).toString("base64");
      const pixels = await page.evaluate(async (src) => {
        const image = new window.Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        return { width: image.naturalWidth, data: [...context.getImageData(0, 0, canvas.width, canvas.height).data] };
      }, `data:image/png;base64,${png}`);
      const n = Number(size);
      assert.equal(pixels.width, n, `${file} is ${n}px`);
      const at = (x, y) => pixels.data.slice((y * n + x) * 4, (y * n + x) * 4 + 4);
      for (const [x, y] of [
        [0, 0],
        [n - 1, 0],
        [0, n - 1],
        [n - 1, n - 1]
      ]) {
        assert.ok(at(x, y)[3] < 128, `${file} has a rounded corner at ${x},${y}`);
      }
      const white = (pixel) => pixel[0] > 240 && pixel[1] > 240 && pixel[2] > 240 && pixel[3] === 255;
      const reach = Math.max(1, Math.round(n / 24));
      const cell = (column, row) => {
        const cx = Math.round(n / 2 + (column - 1) * n * 0.28 - 0.5);
        const cy = Math.round(n / 2 + (row - 1) * n * 0.28 - 0.5);
        let count = 0;
        for (let y = cy - reach; y <= cy + reach; y++) {
          for (let x = cx - reach; x <= cx + reach; x++) if (white(at(x, y))) count += 1;
        }
        return count;
      };
      const on = ["2,0", "0,1", "2,1", "1,2"];
      for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 3; column++) {
          const lit = cell(column, row);
          if (on.includes(`${column},${row}`))
            assert.equal(lit, (reach * 2 + 1) ** 2, `${file} cell ${column},${row} is on`);
          else assert.equal(lit, 0, `${file} cell ${column},${row} is off`);
        }
      }
      const corner = Math.ceil(n / 4);
      const inCorner = (x, y) => (x < corner || x >= n - corner) && (y < corner || y >= n - corner);
      const soft = [];
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) if (!inCorner(x, y) && at(x, y)[3] !== 255) soft.push(`${x},${y}`);
      }
      assert.deepEqual(soft, [], `${file} is a full tile with no soft edge outside its rounded corners`);
    }
  } finally {
    await browser.close();
  }
});

test("the popup, signed out, offers to connect as a plain button under one main action", async () => {
  const browser = await chromium.launch();
  try {
    const page = await openPopup(browser, { token: null, page: (route) => route.abort() });
    await page.getByRole("button", { name: "Connect account" }).waitFor();
    assert.equal(await page.locator(".button.primary").count(), 1);
    assert.match(await page.locator("#main-label").textContent(), /Run a full audit/);
    await page.locator("#summary-detail:not(:empty)").waitFor();
    assert.doesNotMatch(await page.locator("#status").textContent(), /^Live check:/, "no audit count to tell apart");
    assert.match(await page.locator("#summary-detail").textContent(), /^Live check/);
    assert.ok(
      await page
        .getByRole("button", { name: "Connect account" })
        .evaluate((node) => node.classList.contains("secondary"))
    );
  } finally {
    await browser.close();
  }
});

test("the Docs sidebar shows its progress and puts an error under the button that was pressed", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 300, height: 760 } });
    await page.route("https://docs.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: read("integrations/google-docs/Sidebar.html") })
    );
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
      route.fulfill({ contentType: "text/css", body: "" })
    );
    await page.addInitScript(() => {
      const answers = {
        sidebarState: { ok: { connected: true, title: "Trail shoes", site: "acme.example" } },
        checkDraft: { pending: true }
      };
      window.__answer = answers;
      const runner = () => {
        let ok = () => {};
        let fail = () => {};
        const proxy = new Proxy(
          {},
          {
            get(_, name) {
              if (name === "withSuccessHandler") return (fn) => ((ok = fn), proxy);
              if (name === "withFailureHandler") return (fn) => ((fail = fn), proxy);
              return () => {
                const answer = window.__answer[name] || {};
                if (answer.pending) window.__finish = (error) => fail(new Error(error));
                else setTimeout(() => ok(answer.ok), 0);
              };
            }
          }
        );
        return proxy;
      };
      window.google = {
        script: {
          get run() {
            return runner();
          }
        }
      };
    });
    await page.goto("https://docs.test/sidebar");
    await page.getByLabel("Search term").fill("trail shoes");
    await page.getByRole("button", { name: "Check draft" }).click();
    assert.equal(await page.getByRole("status").filter({ hasText: "Checking the draft" }).count(), 1);
    assert.ok(await page.getByRole("button", { name: "Check draft" }).isDisabled());
    await page.evaluate(() => window.__finish("SEO Fix Kit didn't answer. Try again in a minute."));
    const alert = page.getByRole("alert");
    assert.match(await alert.textContent(), /didn't answer/);
    const placed = await alert.evaluate((node) =>
      node.previousElementSibling?.contains(document.getElementById("run"))
    );
    assert.ok(placed, "the error sits right under the Check draft button");
    assert.ok(await page.getByRole("button", { name: "Check draft" }).isEnabled());
    assert.equal(await page.locator("#check button.primary").count(), 1, "one main button");
  } finally {
    await browser.close();
  }
});

async function openSidebar(browser, answers) {
  const page = await browser.newPage({ viewport: { width: 300, height: 760 } });
  await page.route("https://docs.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: read("integrations/google-docs/Sidebar.html") })
  );
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ contentType: "text/css", body: "" }));
  await page.addInitScript((initial) => {
    window.__answer = initial;
    window.__calls = [];
    const runner = () => {
      let ok = () => {};
      let fail = () => {};
      const proxy = new Proxy(
        {},
        {
          get(_, name) {
            if (name === "withSuccessHandler") return (fn) => ((ok = fn), proxy);
            if (name === "withFailureHandler") return (fn) => ((fail = fn), proxy);
            return () => {
              window.__calls.push(name);
              const queue = window.__answer[name] || [{}];
              const answer = queue.length > 1 ? queue.shift() : queue[0];
              setTimeout(() => (answer.fail ? fail(new Error(answer.fail)) : ok(answer.ok)), 0);
            };
          }
        }
      );
      return proxy;
    };
    window.google = {
      script: {
        get run() {
          return runner();
        }
      }
    };
  }, answers);
  await page.goto("https://docs.test/sidebar");
  return page;
}

test("the Docs sidebar shows a failed first load in plain words with a way to try again", async () => {
  const browser = await chromium.launch();
  try {
    const page = await openSidebar(browser, {
      sidebarState: [
        { fail: "Exception: Service Documents failed while accessing document with id 1AbC." },
        { ok: { connected: true, title: "Trail shoes", site: "acme.example" } }
      ]
    });
    const alert = page.getByRole("alert").filter({ hasText: "Google Docs" });
    await alert.waitFor();
    assert.equal(
      await alert.textContent(),
      "Google Docs couldn't read this document just now. Reload it, then try again."
    );
    assert.ok(await alert.isVisible(), "the error is on screen, not in a hidden section");
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("button", { name: "Check draft" }).waitFor();
    assert.ok(await page.getByRole("button", { name: "Check draft" }).isVisible());
    assert.equal(await page.locator("#loadFailed").isVisible(), false);
    assert.equal(await page.locator("#loading").isVisible(), false);
  } finally {
    await browser.close();
  }
});

test("the Docs sidebar turns Apps Script's own errors into plain words and keeps the add-on's own messages", async () => {
  const browser = await chromium.launch();
  try {
    const cases = [
      [
        "Exception: Service invoked too many times for one day: urlfetch.",
        "Google's daily limit for this add-on is used up. Try again tomorrow."
      ],
      [
        "Exception: Bandwidth quota exceeded: https://seofixkit.com/api/v1/drafts/check.",
        "Google's daily limit for this add-on is used up. Try again tomorrow."
      ],
      [
        "Exception: Service invoked too many times in a short time: urlfetch. Try Utilities.sleep(1000) between calls.",
        "Google is slowing this add-on down for a moment. Wait a minute, then try again."
      ],
      [
        "Authorization is required to perform that action.",
        "Google needs your OK again. Close this sidebar, reopen the add-on and allow it when Google asks."
      ],
      [
        "Exception: Address unavailable: https://seofixkit.com/api/v1/drafts/check",
        "Can't reach SEO Fix Kit. Try again in a minute."
      ],
      [
        "Exception: DNS error: https://seofixkit.com/api/v1/drafts/check",
        "Can't reach SEO Fix Kit. Try again in a minute."
      ],
      [
        "We're sorry, a server error occurred. Please wait a bit and try again.",
        "Google Docs had a hiccup. Try again in a minute."
      ],
      [
        "Exceeded maximum execution time",
        "This check took too long for Google Docs. Try a shorter document or run it again."
      ],
      [
        "Exception: Exceeded maximum execution time",
        "This check took too long for Google Docs. Try a shorter document or run it again."
      ],
      ["TypeError: Cannot read properties of undefined (reading 'score')", "Something went wrong. Try again."],
      ['ReferenceError: draftHtml is not defined (line 120, file "Code")', "Something went wrong. Try again."],
      ["Exception: ", "Something went wrong. Try again."],
      ["Error: Add your SEO Fix Kit API key first.", "Add your SEO Fix Kit API key first."],
      [
        "Error: The audit timed out before finishing. Run it again.",
        "The audit timed out before finishing. Run it again."
      ]
    ];
    const page = await openSidebar(browser, {
      sidebarState: [{ ok: { connected: true, title: "Trail shoes", site: "acme.example" } }],
      checkDraft: cases.map(([raw]) => ({ fail: raw }))
    });
    const logged = [];
    page.on("console", (message) => message.type() === "error" && logged.push(message.text()));
    await page.getByRole("button", { name: "Check draft" }).waitFor();
    for (const [raw, shown] of cases) {
      await page.getByRole("button", { name: "Check draft" }).click();
      await page.waitForFunction((text) => document.getElementById("error").textContent === text, shown);
      assert.doesNotMatch(await page.locator("#error").textContent(), /urlfetch|Exception|TypeError|line \d/, raw);
    }
    assert.ok(
      logged.filter((line) => line.startsWith("SEO Fix Kit add-on error")).length >= 10,
      `the raw errors are logged: ${logged.length}`
    );
  } finally {
    await browser.close();
  }
});

test("the Docs sidebar says a score is still coming and lets the writer check again", async () => {
  const browser = await chromium.launch();
  try {
    const ready = {
      status: "ready",
      score: 74,
      page: { wordCount: 1812 },
      benchmark: { wordCount: 2100, competitors: [] },
      missingCount: 1,
      actions: [],
      terms: []
    };
    const page = await openSidebar(browser, {
      sidebarState: [{ ok: { connected: true, title: "Trail shoes", site: "acme.example" } }],
      startBrief: [{ ok: { brief: { id: "b1" }, score: { status: "scoring" } } }],
      scoreDocument: [{ ok: ready }]
    });
    await page.getByLabel("Search term").fill("trail shoes");
    await page.getByRole("button", { name: "Score against the top results" }).click();
    await page.getByText("Still checking against the top results").waitFor();
    await page.getByRole("button", { name: "Check again" }).click();
    await page.getByText("1,812 words; the top results average 2,100. 1 term missing.").waitFor();
    assert.deepEqual(await page.evaluate(() => window.__calls), ["sidebarState", "startBrief", "scoreDocument"]);
  } finally {
    await browser.close();
  }
});

test("the WordPress plugin's editor script still parses, and its admin screens load their styles on their own screens only", () => {
  const script = WORDPRESS_PLUGIN_PHP.match(/return <<<'JS'\n([\s\S]*?)\nJS;/)[1];
  assert.doesNotThrow(() => new Function(script), "the block editor sidebar script is valid JavaScript");
  assert.match(script, /el\(C\.Spinner\)/, "scoring shows progress");
  assert.match(script, /'Remove key'/, "an editor can take their key back out");
  assert.match(WORDPRESS_PLUGIN_PHP, /add_action\('admin_enqueue_scripts', array\(__CLASS__, 'admin_assets'\)\);/);
  assert.match(
    WORDPRESS_PLUGIN_PHP,
    /if \('tools_page_' \. self::PAGE !== \$hook && 'index\.php' !== \$hook\) \{\n\t\t\treturn;/
  );
  assert.match(
    WORDPRESS_PLUGIN_PHP,
    /__\('Up %s places', 'seo-fix-kit-connector'\)/,
    "position moves in places, not percent"
  );
  assert.doesNotMatch(WORDPRESS_PLUGIN_PHP, /#1a7f37/, "gains are not painted green");
});

test("the WordPress check page counts in whole words and says when the list is cut short", () => {
  assert.doesNotMatch(WORDPRESS_PLUGIN_PHP, /%2\$d warnings|%3\$d notices/);
  for (const [one, many] of [
    ["%s warning", "%s warnings"],
    ["%s notice", "%s notices"],
    ["And %s more problem.", "And %s more problems."]
  ]) {
    assert.ok(WORDPRESS_PLUGIN_PHP.includes(`_n('${one}', '${many}', `), `${many} goes through _n()`);
  }
  assert.match(WORDPRESS_PLUGIN_PHP, /array_slice\(\$result\['findings'\], 0, 10\)/);
  assert.match(
    WORDPRESS_PLUGIN_PHP,
    /\$more = max\(count\(\$result\['findings'\]\), \$critical \+ \$warnings \+ \$notices\) - \$shown;/
  );
  assert.match(
    WORDPRESS_PLUGIN_PHP,
    /href="' \. esc_url\(\$audit\) \. '"[^>]*>' \. esc_html__\('See them all in the full audit'/
  );
  const script = WORDPRESS_PLUGIN_PHP.match(/return <<<'JS'\n([\s\S]*?)\nJS;/)[1];
  assert.doesNotMatch(script, /' images have no alt text\.'|' alt texts run past/);
});

test("the WordPress plugin words a teaser row like the widget: Structured data problem", () => {
  const label =
    WORDPRESS_PLUGIN_PHP.match(/private static function finding_label\(\$finding\) \{([\s\S]*?)\n\t\}/)?.[1] || "";
  assert.match(label, /__\('%s problem', 'seo-fix-kit-connector'\)/, "the area leads, so it keeps its capital");
  assert.match(label, /translators: %s: area of the site/);
  assert.doesNotMatch(WORDPRESS_PLUGIN_PHP, /A problem in %s/);
});

test("pages opened from Shopify and app sign-in carry the brand, one main button and a way out", async () => {
  const html = plainPageHtml({ title: "Done", body: "<h1>Done</h1>" });
  assert.match(html, /<svg class="mark"/);
  assert.match(html, /<title>Done · SEO Fix Kit<\/title>/);
  assert.match(
    html,
    /\.row \.button,\.row button\{flex:none;width:100%\}/,
    "phone buttons keep their height in a column"
  );

  const failed = await app.fetch(new Request("https://seofixkit.com/shopify?shop=acme.myshopify.com"), {}, ctx);
  assert.equal(failed.status, 503);
  const page = await failed.text();
  assert.match(page, /The Shopify app isn&#39;t available right now\./);
  assert.match(page, /mailto:support@seofixkit\.com/);
  assert.doesNotMatch(page, /on this server/);
});

test("a long button label on a Shopify or sign-in page stays on one line at full width and grows instead of spilling", async () => {
  const body = `<h1>Shopify install didn't finish</h1><p>The install link expired.</p><div class="row"><a class="button secondary" href="mailto:support@seofixkit.com">Contact support</a><a class="button primary" href="https://admin.shopify.com/">Back to Shopify admin</a></div>`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.route("https://plain.test/**", (route) =>
      route.request().url().endsWith(".woff2")
        ? route.fulfill({
            contentType: "font/woff2",
            body: readFileSync(new URL("../public/fonts/inter-latin-wght-normal.woff2", import.meta.url))
          })
        : route.fulfill({
            contentType: "text/html",
            body: plainPageHtml({ title: "Shopify install didn't finish", body })
          })
    );
    await page.goto("https://plain.test/");
    await page.evaluate(() => document.fonts.ready);
    const buttons = () =>
      page.$$eval(".row .button", (nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(node);
          const text = [...range.getClientRects()];
          return {
            text: node.textContent,
            height: box.height,
            lines: new Set(text.map((rect) => Math.round(rect.top))).size,
            fits: text.every((rect) => rect.top >= box.top - 0.5 && rect.bottom <= box.bottom + 0.5)
          };
        })
      );
    for (const button of await buttons()) {
      assert.equal(button.height, 40, `${button.text} is 40px at 1280`);
      assert.equal(button.lines, 1, `${button.text} is one line at 1280`);
      assert.ok(button.fits, `${button.text} fits inside its button`);
    }
    await page.setViewportSize({ width: 320, height: 800 });
    for (const button of await buttons()) {
      assert.ok(button.height >= 40, `${button.text} keeps its height on a phone`);
      assert.ok(button.fits, `${button.text} fits on a phone`);
    }
  } finally {
    await browser.close();
  }
});

test("the WordPress plugin shows a plain message when SEO Fix Kit can't be reached and logs the raw error", () => {
  assert.doesNotMatch(
    WORDPRESS_PLUGIN_PHP,
    /array\('error' => \$response->get_error_message\(\)\)|'seofixkit_unreachable', \$response->get_error_message\(\)/,
    "transport text like cURL error 28 never reaches the admin screen"
  );
  const helper =
    WORDPRESS_PLUGIN_PHP.match(/private static function unreachable_message\(\$error\) \{([\s\S]*?)\n\t\}/)?.[1] || "";
  assert.match(helper, /error_log\('SEO Fix Kit: ' \. \$error->get_error_message\(\)\);/);
  assert.match(helper, /__\('SEO Fix Kit didn\\'t answer\. Try again in a minute\.', 'seo-fix-kit-connector'\)/);
  assert.equal((WORDPRESS_PLUGIN_PHP.match(/self::unreachable_message\(\$response\)/g) || []).length, 2);
});

test("a broken extension sign-in link sends the person back to the extension, not to an MCP client", async () => {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: "missing-client",
    redirect_uri: "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/connected",
    state: "s",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
    scope: "extension"
  });
  const { createTestD1 } = await import("./support/d1.mjs");
  const response = await app.fetch(
    new Request(`https://seofixkit.com/oauth/authorize?${query}`),
    { WAITLIST_DB: createTestD1() },
    ctx
  );
  const text = await response.text();
  assert.match(text, /Start again from the SEO Fix Kit extension in Chrome\./);
  assert.doesNotMatch(text, /MCP client/);
});

test("the popup's live check gives a missing description and a missing H1 the same severity as the full audit", () => {
  const rules = readdirSync("shared/audit/rules")
    .filter((name) => name.endsWith(".js"))
    .map((name) => read(`shared/audit/rules/${name}`))
    .join("\n");
  const auditSeverity = (title) => rules.match(new RegExp(`issue\\(\\s*"(\\w+)",\\s*"${title}"`))?.[1];
  const popupStatus = { critical: "bad", warning: "warn", notice: "warn" };
  const facts = {
    url: "https://acme.example/",
    title: "Acme widgets for small workshops",
    titleCount: 1,
    description: null,
    descriptionCount: 0,
    robots: "",
    xRobotsTag: "",
    robotsTxt: null,
    canonical: "https://acme.example/",
    canonicalCount: 1,
    lang: "en",
    viewport: true,
    h1: [],
    h2Count: 2,
    hreflang: [],
    ogTitle: "a",
    ogImage: "b",
    schemaTypes: [],
    schemaErrors: 0,
    words: 400,
    links: 4,
    internalLinks: 4,
    nofollowInternal: 0,
    images: 0,
    imagesWithoutAlt: 0
  };
  const checks = pageChecks(facts);
  for (const [live, audit] of [
    ["No meta description", "Missing meta description"],
    ["No H1 heading", "Missing H1"]
  ]) {
    const severity = auditSeverity(audit);
    assert.ok(severity, `the audit engine still has "${audit}"`);
    assert.equal(checks.find((check) => check.label === live)?.status, popupStatus[severity], `${live} is ${severity}`);
  }
});

test("the popup calls an empty meta description empty, with the same severity as a missing one", () => {
  const base = {
    url: "https://acme.example/",
    title: "Acme widgets for small workshops",
    titleCount: 1,
    descriptionCount: 1,
    robots: "",
    xRobotsTag: "",
    robotsTxt: null,
    canonical: "https://acme.example/",
    canonicalCount: 1,
    lang: "en",
    viewport: true,
    h1: ["Acme"],
    h2Count: 2,
    hreflang: [],
    ogTitle: "a",
    ogImage: "b",
    schemaTypes: [],
    schemaErrors: 0,
    words: 400,
    links: 4,
    internalLinks: 4,
    nofollowInternal: 0,
    images: 0,
    imagesWithoutAlt: 0
  };
  const missing = pageChecks({ ...base, description: null, descriptionCount: 0 }).find((check) =>
    /meta description/i.test(check.label)
  );
  for (const description of ["", "   "]) {
    const labels = pageChecks({ ...base, description }).map((check) => check.label);
    assert.ok(labels.includes("Meta description is empty"), JSON.stringify(labels));
    assert.ok(
      !labels.some((label) => /only \d+ characters?/.test(label) && /description/i.test(label)),
      "never only 0"
    );
    const empty = pageChecks({ ...base, description }).find((check) => check.label === "Meta description is empty");
    assert.equal(empty.status, missing.status, "the engine treats empty like missing");
  }
  assert.equal(
    pageChecks({ ...base, description: "Short one." }).find((check) => /description/.test(check.label))?.label,
    "Meta description is only 10 characters"
  );
});

test("the WordPress dashboard widget says there is no Search Console data yet instead of showing zeros", (t) => {
  const php = spawnSync("php", ["-v"]);
  if (php.status !== 0) return t.skip("php is not installed");
  const stubs = `<?php
define('ABSPATH', '/');
define('HOUR_IN_SECONDS', 3600);
function __($text) { return $text; }
function esc_html__($text) { return htmlspecialchars($text); }
function esc_html($text) { return htmlspecialchars((string) $text); }
function esc_url($url) { return htmlspecialchars((string) $url); }
function wp_kses($html) { return $html; }
function number_format_i18n($number, $decimals = 0) { return number_format((float) $number, $decimals); }
function _n($one, $many, $count) { return 1 === $count ? $one : $many; }
function wp_parse_url($url, $part = -1) { return parse_url($url, $part); }
function get_transient($key) { return json_decode(getenv('SFK_DATA'), true); }
?>`;
  const plugin = WORDPRESS_PLUGIN_PHP.replace(/\nSEOFixKit_Connector::boot\(\);\s*$/, "\n");
  assert.notEqual(plugin, WORDPRESS_PLUGIN_PHP, "the test loads the plugin without booting it");
  const render = (data) => {
    const result = spawnSync("php", ["-d", "display_errors=stderr"], {
      input: `${stubs}${plugin}\nSEOFixKit_Connector::dashboard_widget();`,
      env: { ...process.env, SFK_DATA: JSON.stringify(data) },
      encoding: "utf8"
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "", "no PHP warnings");
    return result.stdout;
  };
  const reportUrl = "https://seofixkit.com/beta";
  for (const current of [{}, { clicks: 0, impressions: 0, ctr: 0, position: 0 }]) {
    const empty = render({ current, previous: {}, queries: [], pages: [], reportUrl });
    assert.match(empty, /<strong>No Search Console data yet<\/strong>/);
    assert.match(empty, /Google can take a few days to report a new site\./);
    assert.match(empty, /href="https:\/\/seofixkit\.com\/beta"[^>]*>Open in SEO Fix Kit/);
    assert.doesNotMatch(empty, /Average position|seofixkit-figures|0\.0/);
  }
  const full = render({
    current: { clicks: 120, impressions: 4000, ctr: 0.03, position: 8.2 },
    previous: { clicks: 100, impressions: 4000, ctr: 0.03, position: 9.1 },
    queries: [{ key: "steel widgets", clicks: 40 }],
    pages: [],
    reportUrl
  });
  assert.match(full, /Average position<\/div><div class="seofixkit-figure-value">8\.2</);
  assert.doesNotMatch(full, /No Search Console data yet/);
  assert.match(full, /Open in SEO Fix Kit/);
  assert.match(
    full,
    /Click rate<\/div><div class="seofixkit-figure-value">3\.0%<\/div><span class="seofixkit-change">No change</
  );

  const rate = (ctr, before) =>
    render({
      current: { clicks: 100, impressions: 4000, ctr, position: 8 },
      previous: { clicks: 100, impressions: 4000, ctr: before, position: 8 },
      queries: [],
      pages: [],
      reportUrl
    }).match(/Click rate<\/div><div class="seofixkit-figure-value">([^<]+)<\/div>(<span[^>]*>[^<]*<\/span>)?/);
  const up = rate(0.025, 0.0217);
  assert.equal(up[1], "2.5%");
  assert.equal(up[2], '<span class="seofixkit-change">+0.3 pts</span>', "a click rate moves in points, never +16%");
  assert.equal(rate(0.02, 0.031)[2], '<span class="seofixkit-change worse">-1.1 pts</span>');
  assert.equal(rate(0.012, 0)[2], '<span class="seofixkit-change">+1.2 pts</span>', "from 0% is still a change");
});

test("every plain page fits a 320px phone, even with a long store owner email or app name", async () => {
  const longEmail = "marketing.operations.team.lead@very-long-company-name-example.co.uk";
  const pages = {
    "shopify-connected": plainPageHtml({
      title: "Acme is connected",
      body: `<h1>acme-widgets-international-store.myshopify.com is connected</h1><p><strong>${longEmail}</strong> already has an SEO Fix Kit account. Sign in with an email link and your store's audit starts straight away.</p><div class="row"><a class="button primary" href="/beta">Sign in to SEO Fix Kit</a></div>`
    }),
    "oauth-consent": plainPageHtml({
      title: "Connect your AI assistant",
      body: `<h1>Connect Some-Extremely-Long-Assistant-Client-Name-Without-Spaces to SEO Fix Kit?</h1><p class="who">Signed in as <strong>${longEmail}</strong>.</p><p>This app returns to <strong>a-very-long-callback-host-name.example-company.com</strong>.</p><div class="row"><a class="button secondary" href="/">Cancel</a><button type="submit">Allow</button></div>`
    })
  };
  for (const [name, url] of [
    ["oauth-missing", "https://seofixkit.com/oauth/authorize?response_type=code&redirect_uri=https://example.com/cb"],
    ["shopify-503", "https://seofixkit.com/shopify?shop=acme.myshopify.com"]
  ]) {
    const { createTestD1 } = await import("./support/d1.mjs");
    pages[name] = await (await app.fetch(new Request(url), { WAITLIST_DB: createTestD1() }, ctx)).text();
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
    for (const [name, html] of Object.entries(pages)) {
      await page.route("https://plain.test/**", (route) =>
        route.request().url().endsWith(".woff2")
          ? route.fulfill({
              contentType: "font/woff2",
              body: readFileSync(new URL("../public/fonts/inter-latin-wght-normal.woff2", import.meta.url))
            })
          : route.fulfill({ contentType: "text/html", body: html })
      );
      await page.goto("https://plain.test/");
      await page.evaluate(() => document.fonts.ready);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(width <= 320, `${name} is ${width}px wide at 320`);
      await page.unroute("https://plain.test/**");
    }
  } finally {
    await browser.close();
  }
});
