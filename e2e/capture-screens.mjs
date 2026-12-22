// Screenshots every screen (public site, signed-in app, report tabs) on desktop and phone, for UI review.
// Run `npm run build`, start `node --import ./test/cloudflare-workers-hooks.mjs e2e/server.mjs`, then
// `node e2e/capture-screens.mjs <out-dir>`.
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright";

const BASE = process.env.SHOTS_BASE_URL || `http://127.0.0.1:${process.env.E2E_PORT || 4321}`;
const OUT = path.resolve(process.argv[2] || "verify-evidence/screens");
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const FULL = process.env.FULL !== "0";
fs.mkdirSync(OUT, { recursive: true });

const PUBLIC = [
  "/",
  "/pricing",
  "/demo",
  "/check",
  "/methodology",
  "/agencies",
  "/docs",
  "/blog",
  "/about",
  "/vs/screaming-frog",
  "/support",
  "/changelog",
  "/shopify-seo-audit",
  "/tools",
  "/checks",
  "/glossary/canonical-tag",
  "/integrations/google-search-console",
  "/docs/api",
  "/issues/missing-title",
  "/tools/meta-tags",
  "/alternatives/ahrefs-webmaster-tools",
  "/templates/seo-audit-report",
  "/blog/can-ai-crawlers-read-your-site",
  "/status",
  "/security",
  "/roadmap",
  "/proof",
  "/press",
  "/accessibility",
  "/ai-prompts",
  "/terms",
  "/does-not-exist"
];
const SEARCH_PERFORMANCE = {
  status: "ready",
  windowDays: 28,
  range: { startDate: "2026-11-01", endDate: "2026-11-28" },
  sources: {
    searchConsole: "sc-domain:acme-widgets.example",
    analytics: { property: "properties/4242", name: "Acme Widgets" }
  },
  currencyCode: "USD",
  totals: { clicks: 1840, impressions: 52000, previousClicks: 1500, sessions: 2100, keyEvents: 64, revenue: 5120 },
  pages: [
    {
      url: "https://acme-widgets.example/pricing",
      clicks: 610,
      impressions: 9100,
      position: 4.2,
      previousClicks: 500,
      sessions: 700,
      keyEvents: 48,
      revenue: 5120
    },
    {
      url: "https://acme-widgets.example/",
      clicks: 1100,
      impressions: 38000,
      position: 2.1,
      previousClicks: 900,
      sessions: 1250,
      keyEvents: 16,
      revenue: 0
    },
    {
      url: "https://acme-widgets.example/about",
      clicks: 130,
      impressions: 4900,
      position: 9.8,
      previousClicks: 100,
      sessions: 150,
      keyEvents: 0,
      revenue: 0
    }
  ]
};

function serpFixture() {
  const site = "acme-widgets.example";
  const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString();
  const top = (own, rivals) => {
    const urls = rivals.map((domain, index) => `https://${domain}/widgets-${index}`);
    if (own) urls.splice(own - 1, 0, `https://${site}/pricing`);
    return urls.slice(0, 10).map((url, index) => [index + 1, url]);
  };
  const rivals = ["widgetworld.example", "gizmo.example", "reviews.example", "bestof.example", "shopall.example"];
  const keywords = [
    ["widget pricing", 5, 2, ["ai", "fs", "o1", "paa", "o2", "o3", "video"], "reviews.example"],
    ["cheap widgets", 4, 4, ["shop", "o1", "o2", "paa", "o3", "o4"], ""],
    ["widget cost", 3, 3, ["ai", "o1", "o2", "o3", "paa"], ""],
    ["best widgets 2026", 0, 7, ["o1", "o2", "ai", "o3", "o4", "o5", "o6", "o7", "o8"], "bestof.example"]
  ];
  const features = (layout, owner) => ({
    layout,
    estimated: false,
    kg: false,
    snippet: owner ? { domain: owner, url: `https://${owner}/x` } : null,
    questions: [
      { q: "How much does a widget cost?", domain: "reviews.example" },
      { q: "Are cheap widgets worth it?", domain: "" }
    ],
    videos: layout.includes("video") ? ["youtube.com"] : [],
    local: [],
    related: []
  });
  const serpSnapshots = keywords.flatMap(([keyword, now, before, layout, owner]) =>
    [
      [day(8), before],
      [day(1), now]
    ].map(([checked, position]) => ({
      site_domain: site,
      keyword,
      market: "US",
      checked_at: checked,
      position,
      url: position ? `https://${site}/pricing` : "",
      results_json: JSON.stringify(top(position, rivals)),
      ai_sources_json: null,
      features_json: JSON.stringify(features(layout, owner))
    }))
  );
  return {
    serpSnapshots,
    rankTracking: {
      status: "ready",
      market: "US",
      domain: site,
      competitors: ["widgetworld.example"],
      checkedAt: day(1),
      keywords: keywords.map(([keyword, position]) => ({
        keyword,
        position,
        url: position ? `https://${site}/pricing` : "",
        competitors: { "widgetworld.example": 1 },
        difficulty: 40,
        top: [],
        gsc: {
          position: keyword === "best widgets 2026" ? 6.4 : position + 0.3,
          impressions: 900,
          url: `https://${site}/pricing`
        }
      })),
      summary: { tracked: 4, top3: 2, top10: 3, notInTop10: 1, averageDifficulty: 40 },
      drops: { threshold: 3, rows: [{ keyword: "widget pricing", from: 2, to: 5, url: `https://${site}/pricing` }] }
    },
    serpInsights: {
      status: "ready",
      questions: [
        {
          keyword: "widget pricing",
          url: `https://${site}/pricing`,
          missing: ["How much does a widget cost?"],
          answered: 1
        }
      ],
      wrongPages: [
        {
          keyword: "cheap widgets",
          position: 4,
          rankingUrl: `https://${site}/`,
          betterUrl: `https://${site}/cheap-widgets`,
          betterTitle: "Cheap widgets"
        }
      ]
    }
  };
}

const LINK_PROFILE = {
  status: "ready",
  builtAt: "2026-11-01T00:00:00Z",
  source: "Common Crawl web graph",
  target: { domain: "acme-widgets.example", authority: 21, referringDomains: 40, rank: 0, topReferringDomains: [] },
  competitors: [
    { domain: "rival-widgets.com", authority: 48, referringDomains: 300, rank: 0, topReferringDomains: [] },
    { domain: "widgetworld.io", authority: 35, referringDomains: 120, rank: 0, topReferringDomains: [] }
  ],
  linkGap: [
    { domain: "widget-reviews.net", authority: 62, linksTo: ["rival-widgets.com", "widgetworld.io"] },
    { domain: "makers-weekly.org", authority: 44, linksTo: ["rival-widgets.com"] }
  ]
};

const VIEWPORTS = [
  { name: "desktop", options: { viewport: { width: 1440, height: 900 } } },
  { name: "phone", options: { ...devices["iPhone 13"] } }
];

async function signInLink(email) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const messages = await (await fetch(`${BASE}/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
    const link = messages.at(-1)?.text.match(/https?:\/\/\S+\/beta\?access=[A-Za-z0-9_-]+/)?.[0];
    if (link) return new URL(link);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No sign-in email reached ${email}`);
}

const post = (route, body) =>
  fetch(`${BASE}${route}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
const slug = (s) => s.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-") || "home";

async function shot(page, name) {
  if (ONLY && !ONLY.test(name)) return;
  // Scroll the page through once so scroll-reveal sections render before the full-page shot.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(500);
  const tall = await page.evaluate(() => document.body.scrollHeight > 16_000);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: FULL && !tall });
  if (process.env.AUDIT) {
    // Type inventory: every distinct heading, eyebrow, label, metric and button style on the screen.
    const styles = await page.evaluate(() => {
      const roles = {
        h1: "main h1",
        h2: "main h2",
        h3: "main h3",
        h4: "main h4",
        eyebrow: "main [class*='eyebrow']",
        label: "main label",
        metricValue: "main :is([class$='-metrics'], .performance-grid) > * > strong",
        metricLabel: "main :is([class$='-metrics'], .performance-grid) > * > span",
        pill: "main [class*='pill'], main [class*='badge']",
        button: "main button, main .app-button, main .app-button-secondary",
        body: "main p:not([class*='eyebrow']), main li",
        dt: "main dt, main th"
      };
      const out = {};
      for (const [role, selector] of Object.entries(roles)) {
        const seen = {};
        for (const el of document.querySelectorAll(selector)) {
          if (!el.getClientRects().length) continue;
          const cs = getComputedStyle(el);
          const key = [cs.fontSize, cs.fontWeight, cs.textTransform, cs.letterSpacing, cs.color].join(" ");
          (seen[key] ||= []).push(
            `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} "${el.textContent.trim().slice(0, 40)}"`
          );
        }
        out[role] = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [v.length, ...v.slice(0, 4)]]));
      }
      const wide = [];
      for (const el of document.querySelectorAll("body *")) {
        const box = el.getBoundingClientRect();
        if (
          box.width &&
          box.right > window.innerWidth + 1 &&
          !el.closest("[aria-hidden='true'], .sr-only, .visually-hidden")
        ) {
          let clipped = false;
          for (let up = el.parentElement; up; up = up.parentElement) {
            const o = getComputedStyle(up).overflowX;
            if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") {
              clipped = up.getBoundingClientRect().right <= window.innerWidth + 1;
              break;
            }
          }
          if (!clipped)
            wide.push(`${el.tagName.toLowerCase()}.${[...el.classList].join(".")} ${Math.round(box.right)}`);
        }
      }
      out.overflow = {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        wide: wide.slice(0, 8)
      };
      return out;
    });
    fs.writeFileSync(path.join(OUT, `${name}.styles.json`), JSON.stringify(styles, null, 1));
  }
  console.log(name);
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
for (const vp of VIEWPORTS) {
  const context = await browser.newContext({ ...vp.options, deviceScaleFactor: 1, reducedMotion: "reduce" });
  if (process.env.APPEARANCE) {
    await context.addInitScript((value) => localStorage.setItem("seofixkit-appearance", value), process.env.APPEARANCE);
  }
  const page = await context.newPage();
  for (const route of PUBLIC) {
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" }).catch(() => {});
    await shot(page, `${vp.name}-public-${slug(route)}`);
  }
  await page.goto(`${BASE}/beta`, { waitUntil: "networkidle" });
  await shot(page, `${vp.name}-app-signin`);
  const email = `shots-${vp.name}-${Date.now()}@acme-widgets.example`;
  await page.getByLabel("Email").fill(email);
  await page.waitForTimeout(3_100);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLink(email);
  await page.goto(`${BASE}${link.pathname}${link.search}`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: "Home" }).waitFor();
  await shot(page, `${vp.name}-app-overview-empty`);
  await post("/__e2e/plan", { ownerEmail: email, offerKey: "proof_monitoring" });
  await post("/__e2e/paid-fix-pack", { ownerEmail: email });
  await post("/__e2e/site", { ownerEmail: email });
  await post("/__e2e/reports", { ownerEmail: email, score: 61, daysAgo: 7 });
  const { id } = await post("/__e2e/reports", {
    ownerEmail: email,
    score: 72,
    searchPerformance: SEARCH_PERFORMANCE,
    linkProfile: LINK_PROFILE,
    ...serpFixture()
  });
  for (const section of [
    "/beta",
    "/beta/reports",
    "/beta/sites",
    "/beta/sites/acme-widgets.example",
    "/beta/ai-visibility",
    "/beta/leads",
    "/beta/agency",
    "/beta/developers",
    "/beta/developers/webhooks",
    "/beta/developers/widget",
    "/beta/developers/integrations",
    "/beta/developers/docs",
    "/beta/settings",
    "/beta/settings/billing",
    "/beta/settings/notifications",
    "/beta/settings/team",
    "/beta/settings/security",
    "/beta/settings/appearance",
    "/beta/settings/privacy"
  ]) {
    await page.goto(`${BASE}${section}`, { waitUntil: "networkidle" });
    await shot(page, `${vp.name}-app-${slug(section)}`);
  }
  await page.goto(`${BASE}/beta/reports/${id}`, { waitUntil: "networkidle" });
  await page
    .getByRole("button", { name: "Skip tour" })
    .click({ timeout: 3_000 })
    .catch(() => {});
  if (process.env.PRINT) {
    await page.emulateMedia({ media: "print" });
    await page.screenshot({ path: `${OUT}/${vp.name}-report-print.png`, fullPage: true });
    await page.emulateMedia({ media: "screen" });
  }
  const tabs = await page.getByRole("tab").allTextContents();
  for (let i = 0; i < tabs.length; i += 1) {
    await page.getByRole("tab").nth(i).click();
    await page.waitForLoadState("networkidle").catch(() => {});
    await shot(
      page,
      `${vp.name}-report-${String(i).padStart(2, "0")}-${slug(tabs[i].replace(/\d+$/, "").toLowerCase())}`
    );
  }
  // Teaser: a report seen signed out.
  const anon = await browser.newContext({ ...vp.options, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const anonPage = await anon.newPage();
  await anonPage.goto(`${BASE}/beta/reports/${id}`, { waitUntil: "networkidle" });
  await shot(anonPage, `${vp.name}-report-signed-out`);
  await anon.close();
  if (process.env.KEEP) {
    await context.storageState({ path: path.join(OUT, `${vp.name}-state.json`) });
    fs.writeFileSync(path.join(OUT, `${vp.name}-report.txt`), String(id));
  }
  await context.close();
}
await browser.close();
