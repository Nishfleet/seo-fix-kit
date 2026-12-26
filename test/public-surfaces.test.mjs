import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import test from "node:test";
import { WIDGET_FORM_HEIGHTS, widgetEmbedCode, widgetFormHeight } from "../shared/audit-widget-embed.js";
import { browserLaunchError } from "../shared/failure-modes.js";
import { app } from "../worker/index.js";
import { chromium } from "playwright";
import { colorContrast } from "../shared/email-layout.js";
import {
  buildWidgetLeadEmail,
  widgetBrandColors,
  widgetCheckHandler,
  widgetPageHtml
} from "../worker/routes/audit-widget.js";
import { badgeSvg, scoreCardHost, scoreCardHtml, scorePageHtml } from "../worker/routes/badges.js";
import { friendlyCheckError } from "../worker/routes/public-check.js";
import { plainPageHtml } from "../worker/lib/plain-page.js";
import { withPendingConnect } from "../worker/lib/beta-shell.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const WIDGET = "a".repeat(20);
const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

function widgetWorld() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "ent-agency",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: iso(1),
    updated_at: iso(1)
  });
  db.insert("audit_widgets", { id: WIDGET, owner_email: OWNER, created_at: iso(1) });
  return { db, env: { WAITLIST_DB: db } };
}

function widgetCheck(env, audit, fields = { url: "visitor.example", email: "visitor@example.org" }) {
  const request = new Request(`${ORIGIN}/api/embed/${WIDGET}/check`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" },
    body: JSON.stringify({ ...fields, timeToSubmitMs: 5000 })
  });
  return widgetCheckHandler({ audit, isPrivateHost: async () => false })(request, env, { id: WIDGET }, ORIGIN, ctx);
}

/** @param {Buffer} png an 8-bit RGBA, non-interlaced PNG */
const pngPixels = (png) => {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.deepEqual([...png.subarray(24, 29)], [8, 6, 0, 0, 0], "8-bit RGBA, not interlaced");
  const chunks = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12)
    if (png.toString("latin1", at + 4, at + 8) === "IDAT")
      chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const value = raw[y * (stride + 1) + 1 + x];
      const left = x >= 4 ? out[y * stride + x - 4] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const corner = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0;
      const guess = left + up - corner;
      const paeth =
        Math.abs(guess - left) <= Math.abs(guess - up) && Math.abs(guess - left) <= Math.abs(guess - corner)
          ? left
          : Math.abs(guess - up) <= Math.abs(guess - corner)
            ? up
            : corner;
      const predictor = [0, left, up, (left + up) >> 1, paeth][filter];
      out[y * stride + x] = (value + predictor) & 255;
    }
  }
  return out;
};

const leads = (db) => db.prepare("SELECT email, url, score, problems FROM widget_leads").all();

test("a check that can't start shows a plain message and keeps the reason out of the answer", async () => {
  const error = browserLaunchError(new TypeError("Cannot read properties of undefined (reading 'acquire')"));
  assert.equal(error.code, "BROWSER_LAUNCH_FAILED");
  assert.equal(error.message, "The check couldn’t run right now. Try again in a minute.");
  assert.match(error.cause.message, /acquire/);
  assert.equal(await friendlyCheckError(error.message), error.message);
  for (const raw of [
    "Cannot read properties of undefined (reading 'acquire')",
    "TypeError: x is not a function",
    "D1_ERROR: no such column",
    "Something broke. Email support@seofixkit.com."
  ]) {
    const shown = await friendlyCheckError(raw);
    assert.doesNotMatch(shown, /Cannot read|is not a function|D1_|support@/, raw);
  }
});

test("a widget check that fails still saves the lead, with no score, and tells the visitor nothing internal", async () => {
  const { db, env } = widgetWorld();
  const response = await widgetCheck(env, async () => {
    throw browserLaunchError(new TypeError("Cannot read properties of undefined (reading 'acquire')"));
  });
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.error, "The check couldn’t run right now. Try again in a minute.");
  assert.doesNotMatch(JSON.stringify(body), /acquire|support@seofixkit|SEO Fix Kit/);
  const { results } = await leads(db);
  assert.deepEqual(results, [
    { email: "visitor@example.org", url: "https://visitor.example/", score: null, problems: 0 }
  ]);
});

test("a widget check that works fills in the saved lead's score", async () => {
  const { db, env } = widgetWorld();
  const response = await widgetCheck(env, async (url) => ({
    url,
    score: 64,
    summary: { critical: 1, warnings: 2, notices: 0 },
    repairPlan: []
  }));
  assert.equal(response.status, 200);
  const { results } = await leads(db);
  assert.deepEqual(results, [
    { email: "visitor@example.org", url: "https://visitor.example/", score: 64, problems: 3 }
  ]);
});

test("the lead email for a failed check says there is no score yet", () => {
  const email = buildWidgetLeadEmail({
    origin: ORIGIN,
    lead: {
      email: "visitor@example.org",
      url: "https://visitor.example/",
      score: null,
      problems: 0,
      checkFailed: true
    },
    problems: []
  });
  assert.equal(email.subject, "New lead: visitor@example.org (visitor.example)");
  assert.match(email.text, /didn't finish, so there's no score yet/);
  assert.doesNotMatch(email.subject + email.text, /null|\/100/);
});

test("the embed starts at the form's real height for its width, so the host page doesn't jump", () => {
  const code = widgetEmbedCode(ORIGIN, "abc");
  assert.match(code, /height="377"/);
  assert.match(code, /w<300\?430:w<375\?407:w<480\?380:w<520\?400:377/);
  assert.equal(widgetFormHeight(272), 430);
  assert.equal(widgetFormHeight(342), 407);
  assert.equal(widgetFormHeight(640), 377);
  assert.equal(WIDGET_FORM_HEIGHTS.at(-1)[0], Infinity);
});

test("the badge mark is the logo's pattern, and a badge that is off says so instead of pending", async () => {
  const favicon = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
  const cells = (svg) =>
    [
      ...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="12" height="12" rx="3\.5"[^>]*?(fill-opacity="0\.22")?\/>/g)
    ].map(([, x, y, dim]) => `${x},${y},${dim ? "dim" : "on"}`);
  assert.equal(cells(favicon).length, 9);
  assert.deepEqual(cells(badgeSvg(80)), cells(favicon));
  assert.match(badgeSvg(80), /fill="#0f7a56"/);

  const env = { WAITLIST_DB: createTestD1() };
  const response = await app.fetch(new Request(`${ORIGIN}/badge/${"b".repeat(20)}.svg`), env, ctx);
  assert.equal(response.status, 404);
  assert.match(response.headers.get("content-type"), /^image\/svg\+xml/);
  const svg = await response.text();
  assert.match(svg, /aria-label="SEO Fix Kit score: no longer shared"/);
  assert.doesNotMatch(svg, /pending/);
});

test("during maintenance a badge is still an image and the widget is a small card a site can frame", async () => {
  const env = { MAINTENANCE_MODE: "true" };
  const badge = await app.fetch(
    new Request(`${ORIGIN}/badge/${"b".repeat(20)}.svg`, { headers: { accept: "image/*" } }),
    env,
    ctx
  );
  assert.equal(badge.status, 200);
  assert.match(badge.headers.get("content-type"), /^image\/svg\+xml/);
  assert.match(await badge.text(), /aria-label="SEO Fix Kit score: SEO score"/);

  const embed = await app.fetch(
    new Request(`${ORIGIN}/embed/${WIDGET}`, { headers: { accept: BROWSER_ACCEPT } }),
    env,
    ctx
  );
  assert.equal(embed.status, 503);
  assert.equal(embed.headers.get("x-frame-options"), null);
  assert.match(embed.headers.get("content-security-policy"), /frame-ancestors \*/);
  const html = await embed.text();
  assert.match(html, /<h1>Back shortly<\/h1>/);
  assert.doesNotMatch(html, /SEO Fix Kit|support@/);
  assert.match(html, /seofixkit:widget-height/);
});

test("a brand colour change reaches the embedded widget on its next load, and an unchanged widget answers 304", async () => {
  const { db, env } = widgetWorld();
  const load = (etag) =>
    app.fetch(
      new Request(`${ORIGIN}/embed/${WIDGET}`, {
        headers: { accept: BROWSER_ACCEPT, ...(etag ? { "if-none-match": etag } : {}) }
      }),
      env,
      ctx
    );
  const first = await load();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-cache", "every load asks whether the widget changed");
  const etag = first.headers.get("etag");
  assert.match(etag, /^W\/"[0-9a-f]{24}"$/);
  assert.match(await first.text(), /--brand: #0f7a56/i);

  const same = await load(etag);
  assert.equal(same.status, 304);
  assert.equal(await same.text(), "");
  assert.equal(same.headers.get("x-frame-options"), null, "a 304 never adds a header that blocks framing");
  assert.match(same.headers.get("content-security-policy"), /frame-ancestors \*/);
  const policy = first.headers.get("content-security-policy");
  assert.equal(same.headers.get("content-security-policy"), policy, "a 304 keeps the 200's policy, not a weaker one");
  const scriptSrc = policy.split(";").find((part) => part.trim().startsWith("script-src"));
  assert.match(scriptSrc, /'sha256-[A-Za-z0-9+/]+=*'/);
  assert.doesNotMatch(scriptSrc, /unsafe-inline|nonce-/);
  assert.match(policy, /object-src 'none'/);
  const reloaded = await load();
  const script = /<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/i.exec(await reloaded.text())[1];
  assert.ok(
    scriptSrc.includes(`'sha256-${createHash("sha256").update(script).digest("base64")}'`),
    "the hash is the page's own script"
  );

  db.insert("report_branding", {
    owner_email: OWNER,
    agency_name: "Northwind",
    brand_color: "#cc2244",
    accent_color: "#cc2244",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const changed = await load(etag);
  assert.equal(changed.status, 200, "a new brand colour is a new version, not the cached one");
  assert.notEqual(changed.headers.get("etag"), etag);
  assert.match(await changed.text(), /--brand: #cc2244/);
});

test("a widget sent the moment it loads waits out the bot check, and a too-fast post gets a plain message", async () => {
  const { env } = widgetWorld();
  const fast = await widgetCheckHandler({
    audit: async () => assert.fail("no audit"),
    isPrivateHost: async () => false
  })(
    new Request(`${ORIGIN}/api/embed/${WIDGET}/check`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.8" },
      body: JSON.stringify({ url: "visitor.example", email: "visitor@example.org", timeToSubmitMs: 400 })
    }),
    env,
    { id: WIDGET },
    ORIGIN,
    ctx
  );
  assert.equal(fast.status, 400);
  assert.deepEqual(await fast.json(), { error: "That was quick. Press Check my site again." });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let sent = null;
    await page.route("https://widget.test/**", (route) => route.abort());
    await page.route("https://widget.test/embed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: widgetPageHtml("https://widget.test", { id: WIDGET, brand: { name: "", color: "#0f7a56" } })
      })
    );
    await page.route(`https://widget.test/api/embed/${WIDGET}/check`, (route) => {
      sent = JSON.parse(route.request().postData());
      return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    });
    await page.goto("https://widget.test/embed");
    await page.fill("#url", "visitor.example");
    await page.fill("#email", "visitor@example.org");
    await page.locator("#email").press("Enter");
    await page.waitForFunction(() => !document.getElementById("error").hidden);
    assert.ok(sent.timeToSubmitMs >= 1200, `posted after the bot window: ${sent.timeToSubmitMs}ms`);
  } finally {
    await browser.close();
  }
});

test("the widget shows its result before writing it and moves focus to the result heading", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("https://widget.test/**", (route) => route.abort());
    await page.route("https://widget.test/embed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: widgetPageHtml("https://widget.test", { id: WIDGET, brand: { name: "", color: "#0f7a56" } })
      })
    );
    await page.route(`https://widget.test/api/embed/${WIDGET}/check`, (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          url: "https://visitor.example/",
          score: 74,
          issues: { critical: 1, warnings: 2, notices: 0 },
          problems: [{ severity: "critical", title: "Structured data problem" }]
        })
      })
    );
    await page.goto("https://widget.test/embed");
    await page.evaluate(() => {
      const result = document.getElementById("result");
      window.__writtenWhileHidden = null;
      new window.MutationObserver(() => {
        if (window.__writtenWhileHidden === null && result.childNodes.length)
          window.__writtenWhileHidden = result.hidden;
      }).observe(result, { childList: true });
    });
    await page.fill("#url", "visitor.example");
    await page.fill("#email", "visitor@example.org");
    await page.locator("#email").press("Enter");
    await page.locator("#result h1").waitFor();
    const state = await page.evaluate(() => {
      const heading = document.querySelector("#result h1");
      const result = document.getElementById("result");
      return {
        writtenWhileHidden: window.__writtenWhileHidden,
        live: result.getAttribute("aria-live"),
        focused: document.activeElement === heading,
        tabindex: heading.getAttribute("tabindex"),
        outline: getComputedStyle(heading).outlineStyle,
        formHidden: document.getElementById("check").hidden
      };
    });
    assert.deepEqual(state, {
      writtenWhileHidden: false,
      live: "polite",
      focused: true,
      tabindex: "-1",
      outline: "solid",
      formHidden: true
    });

    await page.goto("https://widget.test/embed");
    await page.fill("#url", "visitor.example");
    await page.fill("#email", "visitor@example.org");
    await page.waitForTimeout(1300);
    await page.getByRole("button", { name: "Check my site" }).click();
    await page.locator("#result h1").waitFor();
    assert.deepEqual(
      await page.evaluate(() => {
        const heading = document.querySelector("#result h1");
        return {
          focused: document.activeElement === heading,
          focusVisible: heading.matches(":focus-visible"),
          outline: getComputedStyle(heading).outlineStyle
        };
      }),
      { focused: true, focusVisible: false, outline: "none" },
      "a mouse click still moves focus to the result, without a ring around it"
    );
  } finally {
    await browser.close();
  }
});

test("after a server or network error the widget puts focus back on its button", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let answer = null;
    await page.route("https://widget.test/**", (route) => route.abort());
    await page.route("https://widget.test/embed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: widgetPageHtml("https://widget.test", { id: WIDGET, brand: { name: "", color: "#0f7a56" } })
      })
    );
    await page.route(`https://widget.test/api/embed/${WIDGET}/check`, (route) => answer(route));
    await page.goto("https://widget.test/embed");
    await page.fill("#url", "visitor.example");
    await page.fill("#email", "visitor@example.org");
    await page.waitForTimeout(1300);
    const submit = page.getByRole("button", { name: "Check my site" });
    for (const [outcome, respond, message] of [
      [
        "429",
        (route) => route.fulfill({ status: 429, contentType: "application/json", body: "{}" }),
        "Too many checks from here right now. Try again in a few minutes."
      ],
      [
        "422",
        (route) =>
          route.fulfill({
            status: 422,
            contentType: "application/json",
            body: JSON.stringify({ error: "We couldn’t load that page." })
          }),
        "We couldn’t load that page."
      ],
      [
        "network",
        (route) => route.abort("internetdisconnected"),
        "We couldn’t reach the checker. Check your connection and try again."
      ]
    ]) {
      answer = respond;
      await submit.click();
      await page.waitForFunction(() => !document.querySelector("#check button").disabled);
      assert.deepEqual(
        await page.evaluate(() => ({
          error: document.getElementById("error").textContent,
          focus: document.activeElement?.tagName,
          invalid: [...document.querySelectorAll("[aria-invalid]")].length
        })),
        { error: message, focus: "BUTTON", invalid: 0 },
        outcome
      );
    }
  } finally {
    await browser.close();
  }
});

test("server-rendered public pages give the phone toolbar their light page colour", async () => {
  for (const cookie of ["", "sfk_look=new"]) {
    const response = await app.fetch(
      new Request(`${ORIGIN}/pricing`, { headers: { accept: BROWSER_ACCEPT, ...(cookie ? { cookie } : {}) } }),
      { WAITLIST_DB: createTestD1() },
      ctx
    );
    assert.equal(response.status, 200);
    const html = await response.text();
    const newLook = /<html data-look="new"/.test(html);
    assert.equal(newLook, Boolean(cookie) || NEW_LOOK_ON, cookie);
    assert.deepEqual(
      [...html.matchAll(/<meta name="theme-color"[^>]*>/g)].map(([tag]) => tag),
      [`<meta name="theme-color" content="${newLook ? "#ffffff" : "#fbfaf7"}" />`],
      "these pages are light-only, so one light colour"
    );
    if (!newLook) assert.match(html, /meta\[name="theme-color"\]'\)\.forEach\(function\(t\)\{t\.content="#ffffff"\}\)/);
  }
});

test("the phone status bar starts in the page's own colour: light by default, dark only for a dark page", async () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const metas = [...html.matchAll(/<meta name="theme-color"[^>]*>/g)].map(([tag]) => tag);
  assert.deepEqual(metas, [
    '<meta name="theme-color" content="#fbfaf7" media="(prefers-color-scheme: light)" />',
    '<meta name="theme-color" content="#070908" media="(prefers-color-scheme: dark)" />'
  ]);
  const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.theme_color, "#fbfaf7", "the manifest and the light default agree");

  const browser = await chromium.launch();
  try {
    const colours = async (path, colorScheme, appearance) => {
      const page = await browser.newPage({ colorScheme });
      await page.route("https://app.test/**", (route) =>
        route.request().resourceType() === "document"
          ? route.fulfill({ contentType: "text/html", body: html.replaceAll('nonce="__SFK_NONCE__"', "") })
          : route.abort()
      );
      if (appearance)
        await page.addInitScript((value) => localStorage.setItem("seofixkit-appearance", value), appearance);
      await page.goto(`https://app.test${path}`);
      const found = await page.evaluate(() =>
        [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute("content"))
      );
      await page.close();
      return found;
    };
    assert.deepEqual(await colours("/beta", "dark"), ["#fbfaf7", "#fbfaf7"], "the light app on a dark phone");
    assert.deepEqual(await colours("/beta", "light", "dark"), ["#070908", "#070908"], "a person who chose dark");
    assert.deepEqual(await colours("/beta", "dark", "system"), ["#070908", "#070908"]);
    assert.deepEqual(await colours("/beta", "light", "system"), ["#fbfaf7", "#fbfaf7"]);
  } finally {
    await browser.close();
  }
});

test("a turned-off widget is a framable card, not plain text", async () => {
  const response = await app.fetch(
    new Request(`${ORIGIN}/embed/${"c".repeat(20)}`, { headers: { accept: BROWSER_ACCEPT } }),
    { WAITLIST_DB: createTestD1() },
    ctx
  );
  assert.equal(response.status, 404);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  assert.equal(response.headers.get("x-frame-options"), null);
  assert.match(await response.text(), /This check isn’t available right now/);
});

test("the score card shows a drop in a neutral tone and says plainly when there is no score yet", () => {
  const points = [
    { score: 88, created_at: "2026-07-03T09:00:00Z" },
    { score: 62, created_at: "2026-10-03T09:00:00Z" }
  ];
  const down = scoreCardHtml({ host: "shop.example", points });
  assert.match(down, /\.trend \{ align-self: flex-end; color: #5b6b63;/);
  assert.match(down, /\.score-trend-dot \{ background: #5b6b63;/);
  const up = scoreCardHtml({ host: "shop.example", points: [...points].reverse() });
  assert.match(up, /\.trend \{ align-self: flex-end; color: #0f7a56;/);
  const empty = scoreCardHtml({ host: "shop.example", points: [] });
  assert.match(empty, /<span class="empty">No score yet<\/span>/);
  assert.doesNotMatch(empty, /class="score">|class="out">|–/);
  assert.match(empty, /The first score appears after the next check/);
});

test("the score page shows a green 14px change pill on one line and never starts a meta line with a dot, from 320 to 1280", async () => {
  const siteCss = ["tokens", "base", "site"]
    .map((name) => readFileSync(new URL(`../src/design/${name}.css`, import.meta.url), "utf8"))
    .join("\n");
  const interFont = readFileSync(new URL("../public/fonts/inter-latin-wght-normal.woff2", import.meta.url));
  const points = [48, 55, 61, 70, 74].map((score, index) => ({
    score,
    total_findings: 6,
    created_at: `2026-1${index < 2 ? 0 : 1}-${String(index * 5 + 2).padStart(2, "0")}T09:00:00Z`
  }));
  const html = scorePageHtml("https://score.test", { id: "d".repeat(20), host: "acme-widgets.example", points });
  assert.match(html, /<span>Latest check [^<]+ ·<\/span> <span>6 open problems ·<\/span> <span>5 checks shown<\/span>/);
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.route("https://score.test/**", (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/score/" + "d".repeat(20)) return route.fulfill({ contentType: "text/html", body: html });
        if (pathname === "/tokens.css") return route.fulfill({ contentType: "text/css", body: siteCss });
        if (pathname === "/fonts/inter-latin-wght-normal.woff2")
          return route.fulfill({ contentType: "font/woff2", body: interFont });
        return route.abort();
      });
      await page.goto(`https://score.test/score/${"d".repeat(20)}`);
      await page.evaluate(() => document.fonts.ready);
      const layout = await page.evaluate(() => {
        const lines = (element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        };
        const spans = [...document.querySelectorAll(".score-meta span")];
        return {
          pillLines: lines(document.querySelector(".score-change")),
          spanLines: spans.map(lines),
          lineStarts: spans
            .filter((span, index) => index === 0 || span.offsetTop > spans[index - 1].offsetTop)
            .map((span) => span.textContent.trim()[0]),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          pill: (({ color, fontSize, fontWeight }) => ({ color, fontSize, fontWeight }))(
            getComputedStyle(document.querySelector(".score-change"))
          ),
          outOf: getComputedStyle(document.querySelector(".score-out")).fontSize
        };
      });
      assert.deepEqual(
        layout.pill,
        { color: "rgb(15, 122, 86)", fontSize: "14px", fontWeight: "600" },
        `${width}px: the change pill is green and smaller than the score`
      );
      assert.equal(layout.outOf, "20px", `${width}px: "/100" keeps its own size`);
      assert.equal(layout.pillLines, 1, `${width}px: the pill stays on one line`);
      assert.deepEqual(layout.spanLines, [1, 1, 1], `${width}px: each meta item stays whole`);
      assert.ok(!layout.lineStarts.includes("·"), `${width}px: no line starts with a dot`);
      assert.equal(layout.overflow, 0, `${width}px: nothing runs off the side`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("an unknown score page is the branded 404 page, and its card falls back to the site image", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const page = await app.fetch(new Request(`${ORIGIN}/score/${"d".repeat(20)}`), env, ctx);
  assert.equal(page.status, 404);
  assert.match(page.headers.get("content-type"), /^text\/html/);
  assert.match(page.headers.get("x-robots-tag"), /noindex/);
  assert.match(await page.text(), /<h1>Nothing to fix here\.<\/h1>/);
  const card = await app.fetch(new Request(`${ORIGIN}/score/${"d".repeat(20)}/card.png`), env, ctx);
  assert.equal(card.status, 302);
  assert.equal(card.headers.get("location"), `${ORIGIN}/og-image.png`);
});

test("error pages follow the system colour scheme and leave out the chat launcher", async () => {
  const notFound = await app.fetch(
    new Request(`${ORIGIN}/score/${"d".repeat(20)}`),
    { WAITLIST_DB: createTestD1() },
    ctx
  );
  const html = await notFound.text();
  assert.match(html, /prefers-color-scheme: dark\)"\)\.matches\)document\.documentElement\.dataset\.theme="dark"/);
  assert.match(
    html,
    /if\(!document\.documentElement\.dataset\.look&&matchMedia/,
    "the light-only new look stays light"
  );
  assert.match(html, /data-no-chat/);
});

test("the maintenance page links only to what still works", async () => {
  const response = await app.fetch(
    new Request(`${ORIGIN}/pricing`, { headers: { accept: BROWSER_ACCEPT } }),
    { MAINTENANCE_MODE: "true" },
    ctx
  );
  const html = await response.text();
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  const footer = html.slice(html.indexOf("<footer"), html.indexOf("</footer>"));
  assert.doesNotMatch(header, /Check a page|href="\/check"/);
  assert.deepEqual(
    [...header.matchAll(/href="([^"]+)"/g)].map(([, href]) => href),
    ["/status"]
  );
  assert.doesNotMatch(footer, /<a /);
  assert.match(html, /prefers-color-scheme: dark/);
});

test("OAuth and Shopify error pages give a way forward", async () => {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: "missing",
    redirect_uri: "https://example.com/cb",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256"
  });
  const oauth = await (
    await app.fetch(new Request(`${ORIGIN}/oauth/authorize?${query}`), { WAITLIST_DB: createTestD1() }, ctx)
  ).text();
  assert.match(oauth, /<a class="button primary" href="\/beta">Go to SEO Fix Kit<\/a>/);
  assert.match(oauth, /<a class="button secondary" href="mailto:support@seofixkit\.com[^"]*">Contact support<\/a>/);

  const shopify = await (await app.fetch(new Request(`${ORIGIN}/shopify?shop=acme.myshopify.com`), {}, ctx)).text();
  assert.match(
    shopify,
    /<a class="button primary" href="https:\/\/admin\.shopify\.com\/" target="_top">Back to Shopify admin<\/a>/
  );
  assert.match(shopify, /Contact support<\/a>/);
});

test("the consent page lets a person switch account, which signs them out and comes back to the same request", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(session).digest("hex"),
    owner_email: OWNER,
    created_at: iso(),
    expires_at: iso(-1),
    last_seen_at: iso(),
    access_mode: "self-serve"
  });
  const registered = await app.fetch(
    new Request(`${ORIGIN}/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] })
    }),
    env,
    ctx
  );
  const { client_id } = await registered.json();
  const params = {
    response_type: "code",
    client_id,
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    state: "st",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256"
  };
  const consent = await app.fetch(
    new Request(`${ORIGIN}/oauth/authorize?${new URLSearchParams(params)}`, {
      headers: { cookie: `sfk_beta_session=${session}` }
    }),
    env,
    ctx
  );
  const page = await consent.text();
  assert.match(page, /<form id="switch-account" method="post" action="\/oauth\/authorize\/switch-account">/);
  assert.match(
    page,
    /<button class="link" type="submit" form="switch-account">Not you\? Use another account<\/button>/
  );
  assert.match(page, /<a href="\/beta\/developers">Developer API<\/a>/);
  assert.equal(page.match(/Claude/g).length, 1, "the client is named once, in the heading");

  const switched = await app.fetch(
    new Request(`${ORIGIN}/oauth/authorize/switch-account`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: `sfk_beta_session=${session}`,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams(params).toString()
    }),
    env,
    ctx
  );
  assert.equal(switched.status, 303);
  assert.equal(switched.headers.get("location"), "/beta/connect-ai");
  const cookies = switched.headers.getSetCookie().join("\n");
  assert.match(cookies, /sfk_mcp_oauth=[^;]*client_id/);
  assert.match(cookies, /Max-Age=0/);
  const row = await db.prepare("SELECT revoked_at FROM beta_sessions").first();
  assert.ok(row.revoked_at, "the old session is signed out");

  const forged = await app.fetch(
    new Request(`${ORIGIN}/oauth/authorize/switch-account`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString()
    }),
    env,
    ctx
  );
  assert.equal(forged.status, 403);
});

test("a light brand colour never makes the widget unreadable: button text and score switch to ink", () => {
  for (const color of ["#ffd400", "#f5f5f5", "#7fffd4", "#0f7a56", "#163f5f", "#e11d48", "#888888"]) {
    const colors = widgetBrandColors(color);
    assert.equal(colors.brand, color);
    const button = colorContrast(color, colors.buttonText);
    assert.ok(
      button >= 4.5 || button >= colorContrast(color, colors.buttonText === "#ffffff" ? "#0b1712" : "#ffffff"),
      `${color}: button text picks the more readable of white and ink`
    );
    assert.ok(colorContrast(colors.score, "#ffffff") >= 3, `${color}: the big score reads on white`);
  }
  assert.deepEqual(widgetBrandColors("#ffd400"), {
    brand: "#ffd400",
    buttonText: "#0b1712",
    score: "#0b1712",
    edge: "#87918c"
  });
  assert.deepEqual(widgetBrandColors("#0f7a56"), {
    brand: "#0f7a56",
    buttonText: "#ffffff",
    score: "#0f7a56",
    edge: "transparent"
  });
  const html = widgetPageHtml(ORIGIN, { id: WIDGET, brand: { name: "", color: "#ffd400" } });
  assert.match(html, /--brand: #ffd400; --on-brand: #0b1712; --score: #0b1712; --edge: #87918c;/);
  assert.match(html, /button \{ background: var\(--brand\);[^}]*color: var\(--on-brand\);/);
  assert.match(html, /\.score strong \{ color: var\(--score\);/);
});

test("a white or near-white brand still gives the widget a button with a visible edge on the white card", async () => {
  for (const color of ["#ffffff", "#fafafa", "#f5f5f5", "#eeeeee", "#e0e0e0", "#7fffd4"]) {
    const colors = widgetBrandColors(color);
    assert.ok(colorContrast(color, "#ffffff") < 1.5, color);
    assert.notEqual(colors.edge, "transparent", `${color} gets an edge`);
    assert.ok(colorContrast(colors.edge, "#ffffff") >= 3, `${color}: the edge reads on white`);
    assert.equal(colors.buttonText, "#0b1712", `${color}: the label stays ink`);
  }
  for (const color of ["#0f7a56", "#163f5f", "#e11d48", "#cccccc"]) {
    assert.equal(widgetBrandColors(color).edge, "transparent", `${color} needs no edge`);
  }

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
    await page.route("https://widget.test/**", (route) => route.abort());
    await page.route("https://widget.test/embed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: widgetPageHtml("https://widget.test", { id: WIDGET, brand: { name: "", color: "#ffffff" } })
      })
    );
    await page.goto("https://widget.test/embed");
    const button = await page.getByRole("button", { name: "Check my site" }).evaluate((node) => {
      const style = getComputedStyle(node);
      return { background: style.backgroundColor, color: style.color, shadow: style.boxShadow };
    });
    assert.deepEqual(button, {
      background: "rgb(255, 255, 255)",
      color: "rgb(11, 23, 18)",
      shadow: "rgb(135, 145, 140) 0px 0px 0px 1px inset"
    });
  } finally {
    await browser.close();
  }
});

test("the widget's wrong field keeps its red border while it has focus, with a focus ring", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    await page.route("https://widget.test/**", (route) => route.abort());
    await page.route("https://widget.test/embed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: widgetPageHtml("https://widget.test", { id: WIDGET, brand: { name: "", color: "#0f7a56" } })
      })
    );
    await page.goto("https://widget.test/embed");
    const look = (id) =>
      page.locator(`#${id}`).evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          focused: document.activeElement === node,
          border: style.borderTopColor,
          outline: style.outlineStyle,
          outlineWidth: style.outlineWidth
        };
      });
    await page.getByRole("button", { name: "Check my site" }).click();
    assert.deepEqual(await look("url"), {
      focused: true,
      border: "rgb(180, 35, 24)",
      outline: "solid",
      outlineWidth: "2px"
    });
    await page.fill("#url", "visitor.example");
    await page.fill("#email", "not-an-email");
    await page.getByRole("button", { name: "Check my site" }).click();
    assert.deepEqual(await look("email"), {
      focused: true,
      border: "rgb(180, 35, 24)",
      outline: "solid",
      outlineWidth: "2px"
    });
    await page.locator("#url").focus();
    const url = await look("url");
    assert.equal(url.border, "rgb(15, 122, 86)", "a valid field still takes the brand border on focus");
    assert.equal(url.outline, "solid");
  } finally {
    await browser.close();
  }
});

const decodeAttribute = (value) =>
  value.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name]);
const connectAttribute = (html) => {
  const found = html.match(/<html\b[^>]* data-connect="([^"]*)"/);
  return found ? decodeAttribute(found[1]) : null;
};

test("signing in partway through an app or extension connect names what is being connected", async () => {
  const db = createTestD1();
  const shellHtml =
    '<!doctype html><html><head><title>SEO Fix Kit</title></head><body><div id="root"></div></body></html>';
  const env = {
    WAITLIST_DB: db,
    ASSETS: {
      fetch: async () => new Response(shellHtml, { headers: { "content-type": "text/html; charset=utf-8" } })
    }
  };
  const served = async (cookie, path = "/beta/connect-ai") => {
    const response = await app.fetch(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/, "the name is never cached for someone else");
    const html = await response.text();
    return { html, app: connectAttribute(html) };
  };
  const register = async (name, uri) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/oauth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: name, redirect_uris: [uri] })
      }),
      env,
      ctx
    );
    return (await response.json()).client_id;
  };
  const named = async (clientId, uri, extra = {}) => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: uri,
      state: "st",
      code_challenge: "a".repeat(43),
      code_challenge_method: "S256",
      ...extra,
      hop: "1"
    });
    const response = await app.fetch(new Request(`${ORIGIN}/oauth/authorize?${query}`), env, ctx);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/beta/connect-ai", "nothing from the request rides in the URL");
    const cookie = response.headers.get("set-cookie").match(/sfk_mcp_oauth=[^;]+/)[0];
    const pending = await app.fetch(
      new Request(`${ORIGIN}/oauth/authorize/pending`, { headers: { cookie } }),
      env,
      ctx
    );
    assert.equal(pending.headers.get("cache-control"), "no-store");
    const { app: name } = await pending.json();
    assert.equal((await served(cookie)).app, name, "the page's first paint already has the same name");
    return name;
  };
  const claude = "https://claude.ai/api/mcp/auth_callback";
  assert.equal(await named(await register("Claude", claude), claude), "Claude");
  const extension = "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/connected";
  assert.equal(
    await named(await register("SEO Fix Kit", extension), extension, { scope: "extension" }),
    "the Chrome extension"
  );
  assert.equal(
    await named(await register(`Cursor   Agent for   ${"very ".repeat(12)}long teams`, claude), claude),
    "Cursor Agent for very very very very…"
  );
  const unbroken = await named(
    await register("Some-Extremely-Long-Assistant-Client-Name-Without-Spaces", claude),
    claude
  );
  assert.equal(unbroken, "Some-Extremely-Long-Assistant-Client…");
  assert.ok(unbroken.length <= 40);

  const empty = async (cookie) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/oauth/authorize/pending`, { headers: cookie ? { cookie } : {} }),
      env,
      ctx
    );
    return response.json();
  };
  assert.deepEqual(await empty(), { pending: false, app: "" }, "no pending request, no name");
  assert.deepEqual(await empty("sfk_mcp_oauth=client_id%3Dmcp_nope"), { pending: false, app: "" });
  assert.deepEqual(await empty("sfk_mcp_oauth=<b>Totally Official</b>"), { pending: false, app: "" });

  assert.equal(
    await named(await register(`Acme "Agent" & Co's $& tool`, claude), claude),
    `Acme "Agent" & Co's $& tool`
  );
  const hostile = `"><script>alert(1)</script><x a='$&`;
  const injected = withPendingConnect(shellHtml, hostile);
  assert.equal(injected.match(/<script/g), null, "a name can't close the attribute or open a script");
  assert.equal(connectAttribute(injected), hostile, "and it reads back exactly");
  assert.equal((await served()).app, "", "no pending connect: the page says so on first paint");
  assert.equal((await served("sfk_mcp_oauth=client_id%3Dmcp_nope")).app, "");
  const spoofed = await served("", "/beta/connect-ai?app=Evil%20Corp");
  assert.equal(spoofed.app, "");
  assert.doesNotMatch(spoofed.html, /Evil Corp/);
  assert.equal(connectAttribute((await served("", "/beta")).html), null, "other workspace pages are left alone");
});

test("the browser tab icon is the pixel-fitted mark: plain pages link the SVG with the .ico as fallback", () => {
  const plain = plainPageHtml({ title: "Signing in", body: "<h1>Opening SEO Fix Kit…</h1>" });
  assert.match(
    plain,
    /<link rel="icon" href="\/favicon\.ico" sizes="32x32"><link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/
  );
  const ico = readFileSync(new URL("../public/favicon.ico", import.meta.url));
  const frames = new Map(
    Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
      const entry = 6 + index * 16;
      return [
        ico[entry] || 256,
        ico.subarray(ico.readUInt32LE(entry + 12), ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8))
      ];
    })
  );
  assert.deepEqual(
    [...frames.keys()].sort((a, b) => a - b),
    [16, 32, 48]
  );
  for (const size of [16, 32]) {
    const frame = frames.get(size);
    const header = frame.readUInt32LE(0);
    assert.equal(frame.readUInt16LE(14), 32, `${size}px frame is 32-bit`);
    const icoPixels = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) {
        const from = header + ((size - 1 - y) * size + x) * 4;
        const to = (y * size + x) * 4;
        icoPixels.set([frame[from + 2], frame[from + 1], frame[from], frame[from + 3]], to);
      }
    assert.deepEqual(
      icoPixels,
      pngPixels(readFileSync(new URL(`../extension/icons/icon-${size}.png`, import.meta.url))),
      `${size}px frame`
    );
  }
});

test("the connect flow keeps one mark: the plain pages draw the favicon's green tile, and sign-in shows it", () => {
  const cells = (svg) => [...svg.matchAll(/<rect[^>]*>/g)].map(([tag]) => tag.replace(/\s*(class|fill)="[^"]*"/g, ""));
  const favicon = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
  const plain = plainPageHtml({ title: "Signing in", body: "<h1>Opening SEO Fix Kit…</h1>" });
  assert.match(favicon, /fill="#0f7a56"/);
  assert.match(plain, /<svg class="mark"[^>]*><rect width="64" height="64" rx="14" fill="#0f7a56"\/>/);
  assert.deepEqual(cells(plain.match(/<svg class="mark".*?<\/svg>/s)[0]), cells(favicon));
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.equal(read("public/brand/app-icon.svg"), favicon);
  assert.match(read("src/components/BrandTile.jsx"), /src="\/brand\/app-icon\.svg"/);
  assert.match(read("src/pages/beta/SignIn.jsx"), /<a className="app-brand" href="\/">\s*<BrandTile size=\{24\} \/>/);
});

test("the widget checks the website first, marks the field that is wrong and moves focus to it", async () => {
  const { env } = widgetWorld();
  const empty = await widgetCheck(env, async () => assert.fail("no audit"), { url: "", email: "" });
  assert.equal(empty.status, 400);
  assert.deepEqual(await empty.json(), { error: "Enter your website address.", field: "url" });
  const noEmail = await widgetCheck(env, async () => assert.fail("no audit"), { url: "visitor.example", email: "" });
  assert.deepEqual(await noEmail.json(), { error: "Enter a valid email address.", field: "email" });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    await page.route("https://widget.test/**", (route) => route.abort());
    await page.route("https://widget.test/embed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: widgetPageHtml("https://widget.test", { id: WIDGET, brand: { name: "", color: "#ffd400" } })
      })
    );
    await page.route(`https://widget.test/api/embed/${WIDGET}/check`, (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "Enter a website address like example.com.", field: "url" })
      })
    );
    await page.goto("https://widget.test/embed");
    const submit = page.getByRole("button", { name: "Check my site" });
    const state = () =>
      page.evaluate(() => ({
        error: document.getElementById("error").hidden ? "" : document.getElementById("error").textContent,
        focus: document.activeElement?.id || "",
        url: document.getElementById("url").getAttribute("aria-invalid"),
        email: document.getElementById("email").getAttribute("aria-invalid")
      }));

    const under = (field) =>
      page.evaluate((id) => {
        const input = document.getElementById(id).getBoundingClientRect();
        const error = document.getElementById("error").getBoundingClientRect();
        return { next: document.getElementById(id).nextElementSibling?.id, gap: Math.round(error.top - input.bottom) };
      }, field);

    assert.equal(await submit.evaluate((node) => getComputedStyle(node).color), "rgb(11, 23, 18)");
    await submit.click();
    assert.deepEqual(await state(), { error: "Enter your website address.", focus: "url", url: "true", email: null });
    assert.equal(await page.locator("#url").getAttribute("aria-describedby"), "error");
    const urlError = await under("url");
    assert.equal(urlError.next, "error", "the message sits right under the field it names");
    assert.ok(urlError.gap >= 0 && urlError.gap <= 12, `close to its field: ${urlError.gap}px`);

    await page.locator("#url").pressSequentially("v");
    assert.deepEqual(
      await state(),
      { error: "", focus: "url", url: null, email: null },
      "a valid value clears the red state and the message as the person types"
    );
    assert.equal(await page.locator("#url").getAttribute("aria-describedby"), null);

    await page.fill("#url", "visitor.example");
    await page.fill("#email", "visitor@");
    await submit.click();
    assert.deepEqual(await state(), {
      error: "Enter a valid email address.",
      focus: "email",
      url: null,
      email: "true"
    });
    assert.equal((await under("email")).next, "error");
    await page.locator("#email").pressSequentially("example");
    assert.equal((await state()).email, "true", "still red while the email is still not valid");
    await page.locator("#email").pressSequentially(".org");
    assert.deepEqual(await state(), { error: "", focus: "email", url: null, email: null });

    await page.waitForTimeout(1300);
    await submit.click();
    await page.waitForFunction(() => document.getElementById("url").getAttribute("aria-invalid") === "true");
    assert.deepEqual(await state(), {
      error: "Enter a website address like example.com.",
      focus: "url",
      url: "true",
      email: null
    });
    assert.equal((await under("url")).next, "error", "a server answer about the website also sits under it");
  } finally {
    await browser.close();
  }
});

test("the score card keeps a long host's domain and keeps its score label on one line", async () => {
  assert.equal(scoreCardHost("www.shop.example"), "shop.example");
  const long = scoreCardHost("www.shop.very-long-department-name.example-company-website.co.uk");
  assert.equal(long, "shop.very-long…example-company-website.co.uk");
  assert.ok(long.length <= 44);
  assert.match(
    scoreCardHost("a.really-long-subdomain-name.goes-here.example-company-website.com"),
    /…example-company-website\.com$/
  );

  const points = [
    { score: 71, created_at: "2026-11-03T09:00:00Z" },
    { score: 71, created_at: "2026-12-03T09:00:00Z" }
  ];
  const html = scoreCardHtml({
    host: "www.shop.very-long-department-name.example-company-website.co.uk",
    points,
    origin: "https://card.test"
  });
  assert.match(html, />shop\.very-long…example-company-website\.co\.uk</);
  assert.match(html, /\.tone \{[^}]*white-space: nowrap;/);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.route("https://card.test/**", (route) =>
      route.request().url().endsWith("/fonts/inter-latin-wght-normal.woff2")
        ? route.fulfill({
            contentType: "font/woff2",
            body: readFileSync(new URL("../public/fonts/inter-latin-wght-normal.woff2", import.meta.url))
          })
        : route.abort()
    );
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => {
      const host = document.querySelector(".host");
      const tone = document.querySelector(".tone");
      return {
        hostCut: host.scrollWidth > host.clientWidth,
        tone: tone.textContent,
        toneHeight: tone.getBoundingClientRect().height,
        bodyWider: document.body.scrollWidth > 1200
      };
    });
    assert.equal(layout.hostCut, false, "the whole shortened host fits");
    assert.equal(layout.tone, "Room to improve");
    assert.ok(layout.toneHeight < 50, `"Room to improve" stays on one line: ${layout.toneHeight}px`);
    assert.equal(layout.bodyWider, false);
  } finally {
    await browser.close();
  }
});

test("the OAuth error page says what is actually wrong with the link", async () => {
  const page = async (clientId) => {
    const query = new URLSearchParams({ response_type: "code", redirect_uri: "https://example.com/cb" });
    if (clientId !== null) query.set("client_id", clientId);
    const response = await app.fetch(
      new Request(`${ORIGIN}/oauth/authorize?${query}`),
      { WAITLIST_DB: createTestD1() },
      ctx
    );
    return response.text();
  };
  for (const html of [await page(null), await page("")]) {
    assert.match(html, /This sign-in link is missing the app&#39;s details\./);
  }
  for (const html of [await page("missing"), await page(`mcp_${"a".repeat(32)}`)]) {
    assert.match(html, /SEO Fix Kit doesn&#39;t recognise the app in this link\./);
  }
  for (const html of [await page(null), await page("missing")]) assert.doesNotMatch(html, /any more/);
});
