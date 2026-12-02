import assert from "node:assert/strict";
import test from "node:test";
import { buildFixKitFiles, fixKitManifest } from "./fix-kit-files.js";
import { staleTitleYear } from "./page-content-rules.js";
import {
  PLAYBOOKS,
  dataSections,
  refreshGaps,
  GROWTH_PLAYBOOK_PATH,
  buildGrowthPlaybook,
  competitorLabel,
  moneyPage,
  pageStage,
  priceMentions,
  siteName
} from "./playbook-files.js";

const RUNS = 200;

/** @param {number} seed */
function rng(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const api = {
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => items[Math.floor(next() * items.length)],
    bool: () => next() < 0.5,
    word() {
      let out = "";
      for (let i = api.int(3, 8); i > 0; i -= 1) out += "abcdefghijklmnopqrstuvwxyz"[api.int(0, 25)];
      return out;
    },
    text(min = 0, max = 20) {
      return Array.from({ length: api.int(min, max) }, () => api.word()).join(" ");
    }
  };
  return api;
}

/** @param {(r: ReturnType<typeof rng>) => void} property */
function forAll(property) {
  for (let seed = 1; seed <= RUNS; seed += 1) {
    try {
      property(rng(seed * 2654435761));
    } catch (error) {
      error.message = `seed ${seed}: ${error.message}`;
      throw error;
    }
  }
}

function randomReport(r) {
  const origin = `https://${r.word()}.example`;
  const paths = [
    "/",
    "/pricing",
    "/blog/how-to-fix-it",
    "/blog/best-tools-2023",
    "/directory/acme",
    "/vs/rival",
    "/features",
    `/${r.word()}`
  ];
  const pages = Array.from({ length: r.int(0, 6) }, () => {
    const path = r.pick(paths);
    return {
      url: `${origin}${path}`,
      rendered: {
        finalUrl: `${origin}${path}`,
        title: r.pick(["", `${r.text(1, 4)} | ${r.text(1, 3)}`, r.text(1, 8)]),
        h1s: r.bool() ? [r.text(1, 6)] : [],
        description: r.text(0, 20),
        leadText: r.pick(["", "In today's world " + r.text(), r.text(5, 40)]),
        bodyText: r.pick(["", r.text(0, 50), `Starter $${r.int(1, 999)}/month ${r.text(0, 10)}`]),
        wordCount: r.int(0, 3000),
        headings: Array.from({ length: r.int(0, 4) }, () => ({
          level: r.pick(["h2", "h3"]),
          text: r.pick([r.text(1, 5), "Overview", "How does it work?"])
        })),
        tableCount: r.int(0, 2),
        videoEmbeds: r.bool() ? [`https://www.youtube.com/embed/${r.word()}`] : []
      }
    };
  });
  return {
    url: `${origin}/`,
    origin,
    scannedAt: "2026-12-01T00:00:00.000Z",
    pages,
    findings: r.bool()
      ? [
          {
            title: "AI Answer Readiness: articles not updated in over two years",
            affectedPages: pages.slice(0, 2).map((page) => ({ url: page.url, lastDate: "2022-01-01" }))
          }
        ]
      : [],
    repairPlan: pages.map((page) => ({
      title: `${r.pick(["Missing H1", "Generic title", "Vague link text"])} on ${r.word()}`,
      severity: r.pick(["critical", "warning", "notice", "good"]),
      pageUrl: page.url
    })),
    keywordRankAudit: {
      rows: Array.from({ length: r.int(0, 5) }, () => ({
        query: r.text(1, 4),
        pageUrl: r.pick(pages)?.url || "",
        impressions: r.int(0, 5000),
        position: r.int(1, 40)
      }))
    },
    competitorBenchmark: { competitors: r.bool() ? [{ host: `${r.word()}.io` }] : [] },
    backlinkAudit: {
      rows: r.bool() ? [{ sourceUrl: `https://${r.word()}.example/post`, targetUrl: `${origin}/` }] : []
    }
  };
}

function inputUrls(report) {
  return new Set([
    report.url,
    report.origin,
    ...report.pages.flatMap((page) => [page.url, ...(page.rendered.videoEmbeds || [])]),
    ...report.keywordRankAudit.rows.map((row) => row.pageUrl),
    ...report.backlinkAudit.rows.map((row) => row.sourceUrl)
  ]);
}

test("no crawled pages means no playbooks", () => {
  assert.equal(buildGrowthPlaybook({}), null);
  assert.equal(buildGrowthPlaybook({ pages: [] }), null);
});

test("property: the growth playbook is total, deterministic and well formed", () => {
  forAll((r) => {
    const report = randomReport(r);
    const playbook = buildGrowthPlaybook(report);
    assert.deepEqual(buildGrowthPlaybook(report), playbook);
    if (!report.pages.length) return assert.equal(playbook, null);
    assert.equal(playbook.path, GROWTH_PLAYBOOK_PATH);
    assert.ok(playbook.content.startsWith("# Growth playbook for "));
    assert.ok(playbook.content.endsWith("\n") && !playbook.content.endsWith("\n\n"));
    assert.equal(/undefined|NaN|\[object Object\]/.test(playbook.content), false, "leaked a bad value");
    const prose = playbook.content.replace(/^```[\s\S]*?^```$/gm, "");
    assert.equal(prose.match(/^# /gm).length, 1, "one top-level heading outside code blocks");
    const known = PLAYBOOKS.map((spec) => spec.title);
    assert.ok(playbook.sections.length >= 8);
    assert.deepEqual(
      playbook.sections,
      known.filter((title) => playbook.sections.includes(title))
    );
    for (const title of playbook.sections) assert.ok(playbook.content.includes(`\n## ${title}\n`), title);
  });
});

test("property: playbooks never invent a URL; every link comes from the audit or is a search link", () => {
  forAll((r) => {
    const report = randomReport(r);
    const allowed = inputUrls(report);
    for (const file of [buildGrowthPlaybook(report)].filter(Boolean)) {
      for (const [url] of file.content.matchAll(/https?:\/\/[^\s)|"'`<>]+/g)) {
        const trimmed = url.replace(/[.,:;]+$/, "");
        assert.ok(
          allowed.has(trimmed) || trimmed.startsWith("https://www.google.com/search?q="),
          `${file.path} invented ${trimmed}`
        );
      }
    }
  });
});

test("property: every price a playbook quotes appears in the crawled page text", () => {
  forAll((r) => {
    const report = randomReport(r);
    const corpus = report.pages.map((page) => page.rendered.bodyText).join(" ");
    for (const file of [buildGrowthPlaybook(report)].filter(Boolean)) {
      for (const [price] of file.content.matchAll(/\$\d[\d,.]*/g)) {
        assert.ok(corpus.includes(price), `${file.path} quoted ${price} that no page shows`);
      }
    }
  });
});

test("the money page is the striking-distance query with most impressions, else pricing, else home", () => {
  const pages = [
    { url: "https://a.example/", rendered: { finalUrl: "https://a.example/", title: "Acme" } },
    { url: "https://a.example/pricing", rendered: { finalUrl: "https://a.example/pricing", title: "Pricing" } }
  ];
  const rows = [
    { query: "top one", pageUrl: "https://a.example/", impressions: 9000, position: 2 },
    { query: "page two small", pageUrl: "https://a.example/x", impressions: 50, position: 11 },
    { query: "page two big", pageUrl: "https://a.example/y", impressions: 400, position: 14 }
  ];
  assert.equal(moneyPage({ pages, keywordRankAudit: { rows } }).url, "https://a.example/y");
  assert.equal(moneyPage({ pages }).url, "https://a.example/pricing");
  assert.equal(moneyPage({ pages: pages.slice(0, 1) }).url, "https://a.example/");
  assert.equal(moneyPage({}).url, "");
});

test("pages map to the latest awareness stage they serve", () => {
  const stage = (path, title = "") => pageStage({ path, title, h1: "" });
  assert.equal(stage("/pricing"), 4);
  assert.equal(stage("/vs/rival"), 3);
  assert.equal(stage("/best-crm-tools"), 2);
  assert.equal(stage("/blog/how-to-send-invoices"), 1);
  assert.equal(stage("/about"), -1);
  assert.equal(stage("/plansomething"), -1);
});

test("site names, competitor labels and prices come straight from the input", () => {
  assert.equal(
    siteName({ pages: [{ url: "https://a.example/", rendered: { title: "Acme Invoices | Flat fees" } }] }),
    "Acme Invoices"
  );
  assert.equal(siteName({ url: "https://www.acme.example/" }), "acme.example");
  assert.equal(competitorLabel("billstack.io"), "billstack");
  assert.equal(competitorLabel("www.rival.co.uk"), "rival");
  assert.equal(competitorLabel("app.linear.app"), "linear");
  const prices = priceMentions("Free plan. Starter $19/month. Team $49/month. Starter $19/month again.");
  assert.equal(prices.length, 2);
  assert.match(prices[0], /Starter \$19\/month/);
  assert.match(prices[1], /Team \$49\/month/);
  assert.deepEqual(priceMentions("No prices here"), []);
});

test("the video plan appears only when a page embeds a video", () => {
  const base = { url: "https://a.example/", rendered: { finalUrl: "https://a.example/", title: "Acme" } };
  const paths = (report) => buildGrowthPlaybook(report).sections;
  assert.equal(paths({ pages: [base] }).includes("Video repurposing plan"), false);
  const withVideo = { ...base, rendered: { ...base.rendered, videoEmbeds: ["https://player.vimeo.com/video/1"] } };
  assert.ok(paths({ pages: [withVideo] }).includes("Video repurposing plan"));
});

test("the paid fix kit carries one growth playbook, and the locked manifest does not mention it", () => {
  const report = {
    url: "https://a.example/",
    origin: "https://a.example",
    pages: [
      {
        url: "https://a.example/",
        rendered: {
          finalUrl: "https://a.example/",
          title: "Acme | Invoices",
          leadText: "Acme sends invoices from Stripe in 45 milliseconds for a flat fee."
        }
      }
    ],
    repairPlan: [{ title: "Generic title on home", severity: "warning", pageUrl: "https://a.example/" }],
    findings: []
  };
  const files = buildFixKitFiles(report);
  const playbook = files.find((file) => file.path === GROWTH_PLAYBOOK_PATH);
  assert.ok(playbook, "the growth playbook ships in the paid files");
  assert.match(files.find((file) => file.path === "README.md").content, /GROWTH-PLAYBOOK\.md\*\*: growth work/);
  const manifest = fixKitManifest(report);
  assert.equal(JSON.stringify(manifest).includes("playbook"), false, "unpaid visitors are not told about it");
  assert.equal(JSON.stringify(manifest).includes("45 milliseconds"), false);
});

test("a refresh plan lists the structural gaps and none for a page that already passes", () => {
  const page = {
    path: "/blog/best-crm-2023",
    title: "Best CRM tools in 2023",
    lead: "Welcome to our guide to picking a CRM for a small team",
    headings: ["Overview", "Pricing"],
    wordCount: 900,
    tableCount: 0
  };
  const gaps = refreshGaps(page, 2026);
  assert.ok(gaps.includes("Title still says 2023"));
  assert.ok(gaps.includes("Opening paragraph warms up instead of answering"));
  assert.ok(gaps.some((gap) => gap.startsWith("Vague H2s: Overview")));
  assert.ok(gaps.includes("No H2 is phrased as a question buyers ask"));
  assert.ok(gaps.includes("No HTML table to compare options, prices or steps"));
  const fixed = {
    ...page,
    title: "Best CRM tools in 2026",
    lead: "HubSpot, Pipedrive and Attio cover most small teams for under $50 a seat.",
    headings: ["Which CRM is cheapest?", "How do they compare?"],
    tableCount: 1
  };
  assert.deepEqual(refreshGaps(fixed, 2026), []);
});

test("property: the refresh plan flags a title year exactly when the title rule does", () => {
  forAll((r) => {
    const title =
      `${r.pick(["Best", "Top", "Guide to", ""])} ${r.text(1, 3)} ${r.pick(["", r.int(2010, 2030)])}`.trim();
    const page = { path: "/blog/x", title, lead: "", headings: [], wordCount: 100, tableCount: 0 };
    const year = r.int(2020, 2030);
    assert.equal(
      refreshGaps(page, year).some((gap) => gap.startsWith("Title still says")),
      Boolean(staleTitleYear(title, year))
    );
  });
});

test("property: scraper protection appears only for data sections the crawl actually found", () => {
  forAll((r) => {
    const report = randomReport(r);
    const playbook = buildGrowthPlaybook(report);
    if (!playbook) return;
    const pages = report.pages.map((page) => ({ path: new URL(page.url).pathname }));
    const sections = dataSections(pages);
    assert.equal(playbook.sections.includes("Scraper protection that keeps search traffic"), sections.length > 0);
    for (const prefix of sections)
      assert.ok(pages.some((page) => page.path.startsWith(`${prefix}/`) || page.path === prefix));
    assert.deepEqual(dataSections([...pages].reverse()), sections, "order does not matter");
    assert.ok(!sections.includes("/blog") && !sections.includes("/pricing"));
  });
});

test("the site move kit lists crawled URLs and a redirect checker, and opens no URL of its own", () => {
  const report = {
    url: "https://a.example/",
    pages: [
      { url: "https://a.example/", rendered: { finalUrl: "https://a.example/", title: "Acme" } },
      { url: "https://a.example/a,b", rendered: { finalUrl: "https://a.example/a,b", title: "Comma" } }
    ]
  };
  const content = buildGrowthPlaybook(report).content;
  assert.match(content, /old_url,new_url\nhttps:\/\/a\.example\/,\n"https:\/\/a\.example\/a,b",/);
  assert.match(content, /verify-redirects\.sh/);
  assert.match(content, /MAX_HOPS/);
});

test("every writing, outreach and site-change skill has a playbook", () => {
  const covered = new Set(PLAYBOOKS.flatMap((spec) => spec.skills));
  for (const skill of [
    "intro",
    "blitz-copy",
    "understand-customers",
    "scribiz",
    "diff-marketing",
    "parasite-and-pr",
    "customer-journey",
    "blitz-seo",
    "seo-autopilot",
    "proof-kb",
    "vs-and-alternatives",
    "honest-link-outreach",
    "reddit-serp",
    "linkdr",
    "directory-submissions",
    "awesome-tools",
    "blog-refresher",
    "seo-title-optimization",
    "domain-migration",
    "block-ai-scrapers"
  ]) {
    assert.ok(covered.has(skill), skill);
  }
});
