import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import { isAssetUrl, pageBacklinks } from "../shared/backlinks.js";
import { parseBacklinkRows } from "../shared/backlink-audit.js";
import {
  buildCompetitorPlaybook,
  calendarCsv,
  calendarIcs,
  classifyPage,
  competitorPlaybookTeaser,
  decodeCsvBytes,
  matchTopic,
  parseDelimited,
  parseMetric,
  parseTopPagesCsv,
  scheduleCalendar,
  topicTokens
} from "../shared/competitor-playbook.js";
import { fetchCompetitorSitemapPages } from "../shared/competitor-sitemaps.js";
import { csv } from "../shared/text.js";
import { getCompetitorPlaybook, playbookKey, uploadCompetitorPlaybook } from "../worker/routes/competitor-playbook.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-05T06:00:00Z");
const GLOSSARY = ["react-js", "next-js", "vue-js", "markdown", "preact", "svelte", "astro", "remix", "nuxt", "graphql"];

function sanityExport() {
  const rows = [["URL", "Current traffic", "Ref. domains", "Current top keyword", "Title"]];
  rows.push(["https://www.sanity.io/", "4291", "7431", "sanity", "Sanity: The Content Operating System"]);
  GLOSSARY.forEach((term, index) =>
    rows.push([
      `https://www.sanity.io/glossary/${term}`,
      String(1000 - index * 50),
      "0",
      `what is ${term.replace(/-/g, " ")}`,
      `What is ${term.replace(/-/g, " ")}? | Sanity`
    ])
  );
  rows.push(["https://www.sanity.io/contentful-vs-sanity", "300", "4", "contentful vs sanity", "Contentful vs Sanity"]);
  rows.push(["https://cdn.sanity.io/images/abc/logo.png", "90", "4130", "sanity logo", "logo"]);
  return rows.map((row) => row.join("\t")).join("\r\n");
}

const utf16 = (text) => new Uint8Array([0xff, 0xfe, ...Buffer.from(text, "utf16le")]);

test("an Ahrefs UTF-16 Top Pages export reproduces the glossary playbook and drops CDN rows", () => {
  const parsed = parseTopPagesCsv(decodeCsvBytes(utf16(sanityExport())));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.domain, "sanity.io");
  assert.equal(parsed.assetRows, 1);
  assert.equal(parsed.pages.length, 12);
  const playbook = buildCompetitorPlaybook({
    targetUrl: "https://seofixkit.com/",
    ownUrls: ["https://seofixkit.com/glossary/markdown", "https://seofixkit.com/blog/launch"],
    competitors: [{ domain: parsed.domain, source: parsed.source, pages: parsed.pages }],
    now: NOW
  });
  assert.equal(playbook.status, "ready");
  const [entry] = playbook.competitors;
  const glossary = entry.patterns.find((pattern) => pattern.section === "/glossary/");
  assert.equal(glossary.pages, 10);
  assert.equal(glossary.zeroLinkShare, 100);
  assert.ok(
    entry.insights.some((line) => line.includes("glossary pages under /glossary/") && line.includes("You have 1"))
  );
  const topics = playbook.gaps.map((gap) => gap.topic);
  assert.ok(!topics.some((topic) => topic.includes("markdown")), "a topic you already cover is not a gap");
  assert.equal(playbook.gaps[0].targetKeyword, "what is react js");
  assert.equal(playbook.gaps[0].suggestedPath, "/glossary/react-js");
  assert.equal(playbook.gaps[0].linkEffort, "none");
  assert.equal(playbook.calendar[0].weekOf, "2026-12-07");
  const teaser = competitorPlaybookTeaser(playbook);
  assert.deepEqual(Object.keys(teaser).sort(), ["calendarItems", "competitors", "gaps", "patterns", "status"]);
  assert.ok(!JSON.stringify(teaser).includes("glossary"), "the teaser hints without naming topics");
});

test("Semrush comma CSV with thousands separators and percent columns parses", () => {
  const text =
    'URL,Traffic,Traffic (%),Number of Keywords\n"https://rival.com/integrations/slack","1,234",12.5%,40\nhttps://rival.com/integrations/notion,800,8%,22\n';
  const parsed = parseTopPagesCsv(text);
  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.pages.map((page) => page.traffic),
    [1234, 800]
  );
  assert.equal(classifyPage(parsed.pages[0].url), "integration");
});

test("a file with no URL column is refused with a reason", () => {
  assert.equal(parseTopPagesCsv("Keyword,Volume\nseo,100\n").ok, false);
});

const cell = fc
  .string({ minLength: 1, maxLength: 12 })
  .map((value) => value.replace(/[\t;\r\n\u0000-\u001f]/g, "x").trim())
  .filter((value) => value !== "" && !/^[=+\-@]/.test(value) && !value.startsWith('"'));

test("property: parseDelimited reads back every table csv() writes", () => {
  fc.assert(
    fc.property(
      fc
        .integer({ min: 2, max: 5 })
        .chain((width) =>
          fc.array(fc.array(cell, { minLength: width, maxLength: width }), { minLength: 1, maxLength: 6 })
        ),
      (rows) => {
        assert.deepEqual(parseDelimited(csv(rows)), rows);
      }
    )
  );
});

test("property: parseMetric reads plain and thousands-separated integers exactly", () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 10_000_000 }), (value) => {
      assert.equal(parseMetric(String(value)), value);
      assert.equal(parseMetric(value.toLocaleString("en-US")), value);
    })
  );
});

const label = fc.stringMatching(/^[a-z][a-z0-9]{1,8}$/);

test("property: CDN subdomains and embedded files are assets; plain pages are not", () => {
  fc.assert(
    fc.property(label, label, fc.constantFrom("cdn", "assets", "static", "images", "img2"), (name, page, sub) => {
      fc.pre(
        !/^(?:cdn\d*|assets?\d*|static\d*|statics|img\d*|images?\d*|media\d*|files|uploads?|storage|res|fonts?|videos?|dl|download)$/.test(
          name
        )
      );
      assert.equal(isAssetUrl(`https://${sub}.${name}.io/${page}`), true);
      assert.equal(isAssetUrl(`https://www.${name}.io/${page}`), false);
      assert.equal(isAssetUrl(`https://${name}.io/${page}.png`), true);
      assert.equal(
        isAssetUrl(`https://${sub}.io/${page}`),
        false,
        "a registrable domain is never an asset host by name"
      );
    })
  );
});

test("Common Crawl backlinks skip CDN targets and count them per domain", () => {
  const record = {
    Envelope: {
      "WARC-Header-Metadata": { "WARC-Type": "response", "WARC-Target-URI": "https://blog.net/post" },
      "Payload-Metadata": {
        "HTTP-Response-Metadata": {
          "HTML-Metadata": {
            Links: [
              { path: "A@/href", url: "https://cdn.sanity.io/images/a.png", text: "" },
              { path: "A@/href", url: "https://cdn.sanity.io/files/b", text: "" },
              { path: "A@/href", url: "https://www.sanity.io/glossary", text: "glossary" }
            ]
          }
        }
      }
    }
  };
  const counts = new Map();
  const links = pageBacklinks(record, new Set(["sanity.io"]), counts);
  assert.deepEqual(
    links.map((link) => link.target),
    ["https://www.sanity.io/glossary"]
  );
  assert.equal(counts.get("sanity.io"), 2);
  const imported = parseBacklinkRows(
    {
      backlinks: [
        { sourceUrl: "https://a.com/x", targetUrl: "https://cdn.site.com/logo.png" },
        { sourceUrl: "https://a.com/y", targetUrl: "https://site.com/pricing" }
      ]
    },
    "https://site.com/"
  );
  assert.equal(imported.rows.length, 1);
  assert.equal(imported.assetLinks, 1);
});

const gapArb = fc.array(fc.record({ rank: fc.nat(), topic: label }), { maxLength: 80 });

test("property: the calendar keeps priority order, fills weeks evenly and starts on the next Monday", () => {
  fc.assert(
    fc.property(
      gapArb,
      fc.integer({ min: 1, max: 10 }),
      fc.integer({ min: 1, max: 20 }),
      fc.integer({ min: 0, max: 3e12 }),
      (gaps, perWeek, weeks, now) => {
        const calendar = scheduleCalendar(gaps, { perWeek, weeks, now });
        assert.equal(calendar.length, Math.min(gaps.length, perWeek * weeks));
        calendar.forEach((item, index) => {
          assert.equal(item.topic, gaps[index].topic);
          assert.equal(item.week, Math.floor(index / perWeek) + 1);
          const day = Date.parse(`${item.weekOf}T00:00:00Z`);
          assert.equal(new Date(day).getUTCDay(), 1);
          assert.ok(day > now - 86_400_000 && day <= now + (weeks * 7 + 7) * 86_400_000);
        });
        if (calendar.length) assert.ok(Date.parse(`${calendar[0].weekOf}T00:00:00Z`) > now - 86_400_000);
      }
    )
  );
});

test("property: a topic whose words all appear in one of your URLs is never a gap", () => {
  fc.assert(
    fc.property(fc.uniqueArray(label, { minLength: 1, maxLength: 4 }), fc.boolean(), (words, ownHasIt) => {
      const tokens = topicTokens(words.join(" "));
      fc.pre(tokens.length > 0);
      const ownUrls = ownHasIt ? [`https://me.com/learn/${words.join("-")}`] : ["https://me.com/about"];
      const playbook = buildCompetitorPlaybook({
        targetUrl: "https://me.com/",
        ownUrls,
        competitors: [{ domain: "rival.com", pages: [{ url: `https://rival.com/glossary/${words.join("-")}` }] }],
        now: NOW
      });
      if (ownHasIt) assert.equal(playbook.gaps.length, 0);
      const index = {
        entries: ownUrls.map((url) => ({ url })),
        inverted: new Map(ownHasIt ? tokens.map((token) => [token, [0]]) : [])
      };
      assert.equal(matchTopic(tokens, index).status, ownHasIt ? "covered" : "missing");
    })
  );
});

test("property: page-group traffic shares never exceed 100% and gaps are unique and ranked", () => {
  const page = fc.record({
    url: fc
      .tuple(fc.constantFrom("glossary", "vs", "integrations", "blog", "templates", "x"), label)
      .map(([section, slug]) => `https://rival.com/${section}/${slug}`),
    traffic: fc.option(fc.integer({ min: 0, max: 5000 }), { nil: null }),
    refDomains: fc.option(fc.integer({ min: 0, max: 50 }), { nil: null })
  });
  fc.assert(
    fc.property(fc.array(page, { minLength: 1, maxLength: 60 }), (pages) => {
      const playbook = buildCompetitorPlaybook({
        targetUrl: "https://me.com/",
        competitors: [{ domain: "rival.com", pages }],
        now: NOW
      });
      if (playbook.status !== "ready") return;
      for (const entry of playbook.competitors) {
        const shares = entry.patterns.reduce((sum, pattern) => sum + (pattern.trafficShare || 0), 0);
        assert.ok(shares <= 100.5, `shares ${shares}`);
      }
      const keys = playbook.gaps.map((gap) => [...gap.topic.split(" ")].sort().join(" ") + gap.type);
      assert.equal(new Set(playbook.gaps.map((gap) => gap.rank)).size, playbook.gaps.length);
      assert.ok(keys.length === playbook.gaps.length);
      for (let index = 1; index < playbook.gaps.length; index += 1) {
        assert.ok(playbook.gaps[index - 1].score >= playbook.gaps[index].score);
      }
    })
  );
});

test("a competitor that is really your own domain is skipped", () => {
  const playbook = buildCompetitorPlaybook({
    targetUrl: "https://www.me.com/",
    competitors: [{ domain: "me.com", pages: [{ url: "https://me.com/glossary/a" }] }]
  });
  assert.equal(playbook.status, "skipped");
});

test("the calendar exports as CSV and as an iCalendar file with folded lines", () => {
  const playbook = buildCompetitorPlaybook({
    targetUrl: "https://me.com/",
    competitors: [
      {
        domain: "rival.com",
        pages: GLOSSARY.map((term) => ({
          url: `https://rival.com/glossary/${term}`,
          title: `What is ${term}, really, and why; "quoted"`
        }))
      }
    ],
    now: NOW
  });
  const ics = calendarIcs(playbook.calendar, { domain: "me.com", now: NOW });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, playbook.calendar.length);
  const rows = parseDelimited(calendarCsv(playbook.calendar));
  assert.equal(rows.length, playbook.calendar.length + 1);
  assert.equal(rows[1][0], "2026-12-07");
});

test("competitor sitemaps are read through robots.txt and stop at the time limit", async () => {
  const requested = [];
  const fetcher = async (url) => {
    requested.push(url);
    if (url.endsWith("/robots.txt")) return new Response("Sitemap: https://rival.com/pages.xml\n");
    if (url.endsWith("/pages.xml")) {
      return new Response(
        `<urlset>${GLOSSARY.map((term) => `<url><loc>https://rival.com/glossary/${term}</loc><lastmod>2026-11-01</lastmod></url>`).join("")}</urlset>`,
        { headers: { "content-type": "application/xml" } }
      );
    }
    return new Response("", { status: 404 });
  };
  const result = await fetchCompetitorSitemapPages("https://rival.com/", {
    fetcher,
    privateAddressResolver: () => false
  });
  assert.equal(result.domain, "rival.com");
  assert.equal(result.pages.length, GLOSSARY.length);
  assert.equal(result.pages[0].lastmod, "2026-11-01");
  const late = await fetchCompetitorSitemapPages("https://rival.com/", {
    fetcher,
    privateAddressResolver: () => false,
    timeMs: -1
  });
  assert.equal(late.pages.length, 0);
});

function world() {
  const objects = new Map();
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    REPORTS: {
      objects,
      async put(key, value) {
        objects.set(key, String(value));
      },
      async get(key) {
        if (!objects.has(key)) return null;
        const body = objects.get(key);
        return { text: async () => body, json: async () => JSON.parse(body) };
      }
    }
  };
  return { db, env, objects };
}

function signIn({ db }, ownerEmail) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  return token;
}

function seed({ db }, id, ownerEmail) {
  const url = "https://seofixkit.com/";
  const report = {
    id,
    url,
    origin: url.slice(0, -1),
    score: 80,
    summary: {},
    findings: [],
    pages: [{ url, title: "SEO Fix Kit" }]
  };
  const now = new Date().toISOString();
  db.insert("audit_reports", {
    id,
    url,
    origin: report.origin,
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    owner_email: ownerEmail,
    owner_session_hash: "seeded",
    target_host: "seofixkit.com",
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString()
  });
}

const request = (id, session, body) =>
  new Request(`https://seofixkit.com/api/reports/${id}/competitor-playbook`, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie: `sfk_beta_session=${session}`, "cf-connecting-ip": "203.0.113.7", "content-type": "text/plain" },
    body
  });

test("uploading a Top Pages export saves a playbook only its owner can read", async () => {
  const w = world();
  const owner = signIn(w, "owner@example.com");
  const other = signIn(w, "rival@example.org");
  seed(w, "seofixkit-com-playbook-report-1", "owner@example.com");
  const options = {
    now: NOW,
    privateAddressResolver: () => false,
    fetcher: async () =>
      new Response("<urlset><url><loc>https://seofixkit.com/glossary/markdown</loc></url></urlset>", {
        headers: { "content-type": "application/xml" }
      })
  };
  const response = await uploadCompetitorPlaybook(
    request("seofixkit-com-playbook-report-1", owner, sanityExport()),
    w.env,
    options
  );
  assert.equal(response.status, 200);
  const { playbook } = await response.json();
  assert.equal(playbook.upload.domain, "sanity.io");
  assert.equal(playbook.upload.assetRows, 1);
  assert.ok(!playbook.gaps.some((gap) => gap.topic.includes("markdown")));
  assert.ok(w.objects.has(playbookKey("seofixkit-com-playbook-report-1")));
  const again = await (await getCompetitorPlaybook(request("seofixkit-com-playbook-report-1", owner), w.env)).json();
  assert.equal(again.playbook.generatedAt, playbook.generatedAt);
  assert.equal((await getCompetitorPlaybook(request("seofixkit-com-playbook-report-1", other), w.env)).status, 404);
  const own = await uploadCompetitorPlaybook(
    request("seofixkit-com-playbook-report-1", owner, "URL\nhttps://seofixkit.com/a\n"),
    w.env,
    options
  );
  assert.equal(own.status, 422);
});
