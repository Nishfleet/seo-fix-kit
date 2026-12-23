import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";
import { accountErrorMessage, clip, shortDate } from "../extension/account.js";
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

const POPUP_FILES = ["popup.html", "popup.css", "popup.js", "account.js", "checks.js", "collect.js"];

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
            report: { id: "r1", url: "https://seofixkit.com/beta/reports/r1", auditedAt: "2026-12-20T09:00:00Z" },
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
    await page.getByText("1 open problem on this page").waitFor();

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
    const sub = await page.locator(".account-sub").first().textContent();
    assert.match(sub, /Audited 20 Dec/);
    assert.doesNotMatch(sub, /paid plan/, "a plan upsell isn't a fact about the page");
    assert.match(await page.locator(".account-who").textContent(), /Signed in as owner@acme\.example/);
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
