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
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: FULL });
  console.log(name);
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
for (const vp of VIEWPORTS) {
  const context = await browser.newContext({ ...vp.options, deviceScaleFactor: 1, reducedMotion: "reduce" });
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
  await page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
  await shot(page, `${vp.name}-app-overview-empty`);
  await post("/__e2e/plan", { ownerEmail: email, offerKey: "proof_monitoring" });
  await post("/__e2e/paid-fix-pack", { ownerEmail: email });
  await post("/__e2e/reports", { ownerEmail: email, score: 61, daysAgo: 7 });
  const { id } = await post("/__e2e/reports", {
    ownerEmail: email,
    score: 72,
    searchPerformance: SEARCH_PERFORMANCE,
    linkProfile: LINK_PROFILE
  });
  for (const section of [
    "/beta",
    "/beta/reports",
    "/beta/sites",
    "/beta/ai-visibility",
    "/beta/developers",
    "/beta/billing"
  ]) {
    await page.goto(`${BASE}${section}`, { waitUntil: "networkidle" });
    await shot(page, `${vp.name}-app-${slug(section)}`);
  }
  await page.goto(`${BASE}/beta/reports/${id}`, { waitUntil: "networkidle" });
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
  await context.close();
}
await browser.close();
