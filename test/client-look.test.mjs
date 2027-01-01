import assert from "node:assert/strict";
import test from "node:test";
import { portalLoginHtml, proposalHtml } from "../shared/agency-kit.js";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { CLIENT_LOOK_CSS, CLIENT_LOOK_SCRIPT } from "../shared/client-look.js";
import { clientText, clientTranslator } from "../shared/client-locale.js";

const branding = { agencyName: "Northlight Digital", brandColor: "#5b3cc4", accentColor: "#d9488f" };

test("client pages carry the new look behind the browser's own preview, or for everyone once switched on, never from a link", () => {
  assert.match(CLIENT_LOOK_SCRIPT, /localStorage\.getItem\("seofixkit-look"\)==="new"/);
  assert.doesNotMatch(CLIENT_LOOK_SCRIPT, /location|search|URLSearchParams/);
  assert.match(CLIENT_LOOK_SCRIPT, /nonce="__SFK_NONCE__"/);
  const pages = [
    portalLoginHtml({ branding, action: "/portal/x/login" }),
    proposalHtml({ branding, proposal: { title: "Plan", host: "a.example", items: [], priceCents: 100 } }),
    buildWhiteLabelReportHtml({ branding, report: { url: "https://a.example/", score: 70 } }),
    buildWhiteLabelReportHtml({ branding, locked: true, share: { id: "s1" } })
  ];
  for (const html of pages) {
    assert.ok(html.includes(CLIENT_LOOK_SCRIPT));
    assert.ok(html.includes("--brand: #5b3cc4"));
    assert.ok(html.indexOf(CLIENT_LOOK_SCRIPT) < html.indexOf("</head>"));
    assert.equal(/<html[^>]*data-look="new"/.test(html), NEW_LOOK_ON);
  }
});

test("the new-look report top shows score, change, sections and the first fixes, hidden until the look is on", async () => {
  const { clientReportTopHtml, clientPortalSiteHtml, shortClientDate } =
    await import("../shared/client-look-blocks.js");
  const t = clientTranslator("en");
  const top = clientReportTopHtml({
    t,
    pagesScanned: 38,
    maxPages: 50,
    crawlDay: "20 Dec 2026",
    report: {
      score: 71,
      summary: { critical: 1, warnings: 2 },
      reportDelta: { summary: { scoreDelta: -3 }, previous: { scannedAt: "2026-12-06T00:00:00Z" } },
      pageSummaries: [
        { url: "https://a.example/blog/1", critical: 1 },
        { url: "https://a.example/blog/2" },
        { url: "https://a.example/team/1", warnings: 1 },
        { url: "https://a.example/team/2" }
      ],
      findings: [
        { title: "Missing title on /blog/1", severity: "critical", pageUrl: "https://a.example/blog/1" },
        { title: "Missing title on /blog/2", severity: "critical", pageUrl: "https://a.example/blog/2" },
        { title: "Missing title on home", severity: "critical", pageUrl: "https://a.example/" },
        { title: "Slow image", severity: "warning", pageUrl: "https://a.example/team/1" }
      ],
      repairPlan: [
        { title: "Missing title on /blog/1", scoreGain: 20, severity: "critical" },
        { title: "Missing title on /blog/2", scoreGain: 20, severity: "critical" },
        { title: "Missing title on home", scoreGain: 20, severity: "critical" },
        { title: "Slow image", scoreGain: 5, severity: "warning" }
      ]
    }
  });
  assert.match(top, /class="cl-top nl-only"/);
  assert.match(top, /−3 since 6 Dec/);
  assert.match(top, /<span class="cl-count">1 critical ·<\/span> <span class="cl-count">2 warnings<\/span>/);
  assert.match(top, /38 pages checked, of up to 50 allowed for this audit/);
  assert.match(top, /\/blog<\/span>/);
  assert.equal(top.match(/Missing title</g)?.length, 1);
  assert.doesNotMatch(top, /Missing title on home/);
  assert.match(top, /\+20 points/);
  const site = clientPortalSiteHtml({
    t,
    base: "/portal/x",
    client: {
      reports: [
        { id: "r2", score: 71, createdAt: "2026-12-20T09:00:00Z" },
        { id: "r1", score: 66, createdAt: "2026-12-06T09:00:00Z" }
      ]
    }
  });
  assert.match(site, /<td>20 Dec 2026<\/td>/);
  assert.match(site, /\+5 since 6 Dec</);
  assert.match(
    site,
    /<span class="cl-label" aria-hidden="true">Score trend<\/span><svg class="cl-spark"[^>]*aria-label="Score over the last 2 reports: 66, 71"/
  );
  assert.equal(shortClientDate("2026-11-08T00:00:00Z"), "8 Nov");
  const undated = clientReportTopHtml({
    t,
    report: { score: 71, reportDelta: { summary: { scoreDelta: 5 }, previous: {} } }
  });
  assert.match(undated, /<span class="cl-change">\+5<\/span>/);
  assert.doesNotMatch(undated, /since/);
});

test("printed critical and warning badges differ in colour, and missing titles and H1s say so", () => {
  const html = buildWhiteLabelReportHtml({
    branding,
    report: {
      url: "https://a.example/",
      score: 60,
      findings: [
        { severity: "critical", title: "No title" },
        { severity: "warning", title: "No alt text" }
      ],
      pageSummaries: [
        { url: "https://a.example/", title: "Home", h1: "Welcome", score: 80 },
        { url: "https://a.example/about", title: "", h1: "", score: 40 }
      ]
    }
  });
  const css = html.slice(0, html.indexOf("</style>"));
  const rule = (name) => css.match(new RegExp(`\\n\\s*\\.${name} \\{([^}]*)\\}`))?.[1] || "";
  assert.match(rule("badge-critical"), /#c23a2f/);
  assert.match(rule("badge-warning"), /#c27a12/);
  assert.match(html, /class="badge badge-critical"/);
  assert.match(html, /class="badge badge-warning"/);
  assert.match(rule("cell-missing"), /color: #c23a2f/);
  const row = html.slice(html.indexOf("/about"));
  assert.equal(row.slice(0, row.indexOf("</tr>")).match(/<span class="cell-missing">Missing<\/span>/g)?.length, 2);
  assert.match(row.slice(0, row.indexOf("</tr>")), />40</);
  const es = buildWhiteLabelReportHtml({
    branding,
    locale: { language: "es" },
    report: { url: "https://a.example/", pageSummaries: [{ url: "https://a.example/", title: "Inicio", h1: "" }] }
  });
  assert.doesNotMatch(es, /cell-missing">/, "a column no page has stays hidden");
  const de = buildWhiteLabelReportHtml({
    branding,
    locale: { language: "de" },
    report: {
      url: "https://a.example/",
      pageSummaries: [
        { url: "https://a.example/", title: "Start", h1: "Hallo" },
        { url: "https://a.example/b", title: "B" }
      ]
    }
  });
  assert.match(de, /<span class="cell-missing">Fehlt<\/span>/);
});

test("the portal sign-in keeps the typed email after an error", () => {
  const html = portalLoginHtml({ branding, action: "/portal/x/login", error: "Enter an email.", email: 'a@b"<i>' });
  assert.match(
    html,
    /id="portal-email" name="email" type="text" inputmode="email" autocapitalize="off" spellcheck="false" autocomplete="email" dir="ltr" value="a@b&quot;&lt;i&gt;"/
  );
  assert.doesNotMatch(portalLoginHtml({ branding, action: "/portal/x/login" }), /value=/);
});

test("a dead shared brief link matches the report and proposal unavailable pages", async () => {
  const { readFile } = await import("node:fs/promises");
  const jsx = await readFile(new URL("../src/pages/brief/SharedBrief.jsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/app.css", import.meta.url), "utf8");
  assert.match(jsx, /<h1>\{state\.gone\.title\}<\/h1>/);
  assert.match(jsx, /title: text\("briefNotFound"\)/);
  assert.equal(clientText("en", "briefNotFound"), "This brief isn’t available");
  assert.equal(clientText("de", "briefNotFound"), "Dieses Briefing ist nicht verfügbar");
  assert.equal(clientText("de", "sharedBrief"), "Geteiltes Briefing");
  assert.doesNotMatch(jsx, /This brief isn’t available|This link isn’t right|<span>Shared brief<\/span>/);
  assert.match(jsx, /\[payload\.language, \.\.\.browserLanguages\(\)\]/, "owner language first, then the browser");
  assert.match(
    jsx,
    /await import\("\.\.\/\.\.\/\.\.\/shared\/client-page-strings\.js"\)/,
    "strings load on a dead link only"
  );
  assert.doesNotMatch(jsx, /Brief unavailable/);
  assert.match(jsx, /state\.status === "error" \? " shared-brief-gone"/);
  const gone = css.match(/\n\.shared-brief-gone \{([^}]*)\}/)?.[1] || "";
  assert.match(gone, /background: #fff;/);
  const card = css.match(/\n\.shared-brief-gone \.shared-brief-error \{([^}]*)\}/)?.[1] || "";
  assert.match(card, /background: #fff;/);
  assert.match(card, /max-width: 400px;/);
  assert.match(css, /\.shared-brief-gone \.shared-brief-error h1 \{[^}]*font-size: 22px;/);
  assert.match(css, /\.shared-brief-gone \.shared-brief-error \.form-message\.error \{[^}]*font-size: 15px;/);
  assert.match(
    jsx,
    /<span className="shared-brief-tile" aria-hidden="true">\s*SF\s*<\/span>\s*<span>\s*<strong>SEO Fix Kit<\/strong>\s*<span>\{state\.gone\.label\}<\/span>/,
    "the dead brief page carries the tile, name and subtitle like the dead report page"
  );
  assert.match(
    css,
    /@media \(max-width: 560px\) \{\s*\.shared-brief-gone \.shared-brief-head \{\s*justify-content: flex-start;/
  );
});

test("the report leaves out an empty fix list when it has findings, and says nothing to fix only when there are none", () => {
  const findings = [{ title: "Missing title", severity: "critical", fix: "Add one." }];
  const withFindings = buildWhiteLabelReportHtml({
    branding,
    report: { url: "https://a.example/", score: 70, findings }
  });
  assert.doesNotMatch(withFindings, new RegExp(clientText("en", "nothingToFix")));
  assert.doesNotMatch(withFindings, new RegExp(`<h2>${clientText("en", "fixInOrder")}</h2>`));
  const clean = buildWhiteLabelReportHtml({
    branding,
    report: { url: "https://a.example/", score: 100, findings: [] }
  });
  assert.match(clean, new RegExp(clientText("en", "nothingToFix")));
  const planned = buildWhiteLabelReportHtml({
    branding,
    report: {
      url: "https://a.example/",
      score: 70,
      findings,
      repairPlan: [{ title: "Missing title", fix: "Add one." }]
    }
  });
  assert.match(planned, new RegExp(`<h2>${clientText("en", "fixInOrder")}</h2>`));
});

test("a proposal shows today's score and the score after the work together", () => {
  const html = proposalHtml({
    branding,
    proposal: { title: "Plan", host: "a.example", items: [], priceCents: 100, score: 71, projectedScore: 88 }
  });
  assert.match(
    html,
    /<span class="nl-only cl-move" aria-hidden="true"><b>71<\/b><i>→<\/i><b class="cl-after">88<\/b><\/span>/
  );
  assert.match(
    html,
    /<p class="client-line client-host nl-only">a\.example<\/p>/,
    "the host sits on its own line, so no separator dangles"
  );
  assert.doesNotMatch(proposalHtml({ branding, proposal: { title: "Plan", items: [] } }), /class="[^"]*client-host/);
});

test("portal home says why older audits have no listed report", async () => {
  const { clientPortalSiteHtml } = await import("../shared/client-look-blocks.js");
  const html = clientPortalSiteHtml({
    client: {
      implementation: { audits: 5 },
      reports: [
        { id: "a", score: 88, createdAt: "2026-12-20T00:00:00Z" },
        { id: "b", score: 83, createdAt: "2026-12-06T00:00:00Z" },
        { id: "c", score: 80, createdAt: "2026-11-22T00:00:00Z" },
        { id: "d", score: 77, createdAt: "2026-11-08T00:00:00Z" }
      ]
    },
    base: "/portal/x",
    locale: "en",
    t: clientTranslator("en")
  });
  assert.match(html, /Progress includes 1 older audit whose report has expired\./);
  const many = clientPortalSiteHtml({
    client: { implementation: { audits: 4 }, reports: [{ id: "a", score: 88, createdAt: "2026-12-20T00:00:00Z" }] },
    base: "/portal/x",
    locale: "en",
    t: clientTranslator("en")
  });
  assert.match(many, /Progress includes 3 older audits whose reports have expired\./);
});

test("a dead or lapsed report link shows a message, not a password form", () => {
  const html = buildWhiteLabelReportHtml({
    locked: true,
    gone: true,
    share: { id: "x" },
    error: "This report link was not found or has expired. Ask the sender for a new link."
  });
  assert.match(html, /<h1>This report isn’t available<\/h1>/);
  assert.match(html, /cl-message/);
  assert.doesNotMatch(html, /<form class="password-form"/);
});

test("a dead link page names the problem once", () => {
  const error = "This report is not available right now. Ask Northlight Digital for a new link.";
  const html = buildWhiteLabelReportHtml({
    report: {},
    branding: { agencyName: "Northlight Digital" },
    share: { id: "x" },
    origin: "https://seofixkit.com",
    locked: true,
    gone: true,
    error
  });
  const body = html.slice(html.indexOf("<body"));
  assert.doesNotMatch(body, /class="eyebrow"/);
  assert.equal((body.match(/<h1[\s>]/g) || []).length, 1);
  assert.ok(body.includes(error));
});

test("a proposal in the new look says Proposal in the header, drops repeated eyebrows, uses day-month dates and names the agency", () => {
  const html = proposalHtml({
    branding,
    proposal: {
      title: "Local SEO plan",
      host: "a.example",
      items: [{ title: "Missing title", area: "Content", severity: "warning" }],
      priceCents: 145000,
      nextStepOn: "2027-01-08"
    }
  });
  assert.match(html, /<span class="cl-old">SEO audit report<\/span><span class="nl-only">Proposal<\/span>/);
  assert.match(html, /<p class="eyebrow cl-old">Proposal<\/p>/);
  assert.match(html, /<p class="eyebrow cl-old">Scope<\/p><h2>What we will fix<\/h2>/);
  assert.match(html, /<p class="eyebrow cl-old">Investment<\/p><h2>Price<\/h2>/);
  assert.match(html, /<span class="cl-old">By Jan 8, 2027<\/span><span class="nl-only">By 8 Jan 2027<\/span>/);
  assert.match(
    html,
    /<footer><span class="cl-old">Prepared for your team\.<\/span><span class="nl-only">Northlight Digital · SEO proposal<\/span><\/footer>/
  );
  const custom = proposalHtml({
    branding: { ...branding, footerText: "Northlight Digital, Leeds" },
    proposal: { title: "Plan", host: "a.example", items: [], priceCents: 100 }
  });
  assert.match(custom, /<footer>Northlight Digital, Leeds<\/footer>/);
});

test("dead, locked and missing client pages use headings without a closing full stop in every language", async () => {
  const { clientText } = await import("../shared/client-locale.js");
  for (const language of [
    "en",
    "es",
    "de",
    "fr",
    "pt",
    "it",
    "nl",
    "ja",
    "hi",
    "pl",
    "sv",
    "tr",
    "id",
    "ko",
    "zh",
    "ar"
  ]) {
    for (const key of ["goneTitle", "lockedTitle", "proposalNotFound", "formNotFound", "reportUnavailable"])
      assert.doesNotMatch(clientText(language, key, { name: "X" }), /[.。।]$/, `${language} ${key}`);
  }
  const locked = buildWhiteLabelReportHtml({ branding, locked: true, share: { id: "s1", clientName: "Acme" } });
  assert.match(locked, /<h1>Acme is password protected<\/h1>/);
});

test("a proposal in the new look shows the price once, capitalises severity and says the booking step once", () => {
  const items = [
    { title: "Titles", severity: "critical", area: "Content" },
    { title: "Alt text", severity: "warning", area: "Content" }
  ];
  const base = { title: "Plan", host: "a.example", items, priceCents: 120000, currency: "USD" };
  const booked = { ...base, score: 71, projectedScore: 88, bookingUrl: "https://cal.example/x" };
  const html = proposalHtml({ branding, proposal: booked });
  assert.doesNotMatch(html, /<span>Price<\/span><\/div>/, "the price shows once, in the Price block");
  assert.equal(html.slice(html.indexOf("</head>")).match(/\$1,200/g).length, 1);
  assert.doesNotMatch(html, /Score gain/, "the stats row doesn't repeat the score hero");
  assert.match(html, /<span class="cl-sev cl-sev-critical">critical<\/span>/);
  assert.match(html, /\.cl-sev \{ text-transform: capitalize; \}/);
  assert.match(html, /class="notice next-step cl-old"/);
  assert.doesNotMatch(html, /class="nl-only next-step-line"/);
  const today = Date.parse("2026-12-23T09:00:00Z");
  const dated = proposalHtml({ branding, now: today, proposal: { ...booked, nextStepOn: "2027-01-08" } });
  assert.match(dated, />Book a call<\/a><span class="nl-only cl-book-by">Please book by 8 Jan 2027<\/span><\/p>/);
  for (const nextStepOn of ["2001-01-01", "2026-12-22", "2027-02-30", "soon"]) {
    const stale = proposalHtml({ branding, now: today, proposal: { ...booked, nextStepOn } });
    assert.doesNotMatch(stale, /Please book by|class="nl-only cl-book-by"|By \d/, nextStepOn);
    assert.match(stale, />Book a call<\/a><\/p>/, nextStepOn);
    const told = proposalHtml({ branding, now: today, proposal: { ...booked, nextStep: "Sign", nextStepOn } });
    assert.doesNotMatch(told, /By \d|2001|2027/, nextStepOn);
  }
  const lastDay = proposalHtml({ branding, now: today, proposal: { ...booked, nextStepOn: "2026-12-23" } });
  assert.match(lastDay, /Please book by 23 Dec 2026/);
  assert.doesNotMatch(dated, /next-step-line/);
  const custom = proposalHtml({ branding, proposal: { ...booked, nextStep: "Send the logins" } });
  assert.match(custom, /class="notice next-step"/);
  assert.doesNotMatch(custom, /class="nl-only next-step-line"/);
  const flat = proposalHtml({ branding, proposal: { ...base, score: 80, projectedScore: 80 } });
  assert.equal(flat.slice(flat.indexOf("</head>")).match(/\$1,200/g).length, 1);
  assert.match(
    flat,
    /<meta property="og:description" content="SEO score 80 · \$1,200" \/>/,
    "no arrow when the score stays"
  );
  assert.match(flat, /class="notice next-step"/);
});

test("the portal login-sent page says check your email, names the address and links back to the form", async () => {
  const sent = portalLoginHtml({
    branding,
    action: "/portal/x/login",
    sent: true,
    email: "maria@a.example",
    minutes: 15
  });
  assert.match(sent, /<section class="section cl-message">/);
  assert.match(sent, /<h2>Check your email<\/h2>/);
  assert.doesNotMatch(sent, /Sign in to see your reports/);
  assert.match(sent, /If maria@a\.example has access, a sign-in link is on its way\. It works for 15 minutes\./);
  assert.match(sent, /<a href="\/portal\/x\/login">Use a different email<\/a>/);
  const login = portalLoginHtml({ branding, action: "/portal/x/login" });
  assert.match(login, /<h2>Sign in to see your reports<\/h2>/);
  assert.doesNotMatch(login, /class="section cl-message"/);
  const { clientText } = await import("../shared/client-locale.js");
  for (const language of ["es", "de", "fr", "pt"]) {
    for (const key of ["checkEmail", "linkSentTo", "useDifferentEmail", "bookCallBy", "scoreGain"])
      assert.notEqual(clientText(language, key), clientText("en", key), `${language} ${key}`);
  }
});

test("the portal report table ends its link column at the same edge as the proposal list", async () => {
  const { CLIENT_LOOK_CSS } = await import("../shared/client-look.js");
  assert.match(CLIENT_LOOK_CSS, /\.cl-table :is\(th, td\):last-child \{ padding-inline-end: 0; \}/);
});

test("client pages: no doubled locked eyebrow, parallel dead-link headings, no repeated client name", async () => {
  const { clientText } = await import("../shared/client-locale.js");
  const locked = buildWhiteLabelReportHtml({ branding, locked: true, share: { id: "s1", clientName: "Acme" } });
  assert.match(locked, /<p class="eyebrow cl-old">Password-protected report<\/p>/);
  for (const language of ["en", "es", "de", "fr", "ja", "ar"]) {
    assert.notEqual(clientText(language, "goneTitle"), clientText(language, "proposalNotFound"), language);
    assert.ok(clientText(language, "proposalBy", { agency: "N" }).includes("N"), language);
  }
  assert.equal(clientText("en", "proposalNotFound"), "This proposal isn’t available");
  const items = [{ title: "Titles", severity: "critical", area: "Content" }];
  const named = proposalHtml({
    branding,
    proposal: { title: "Fix plan for Acme Dental", clientName: "Acme Dental", items, priceCents: 100, currency: "USD" }
  });
  assert.match(
    named,
    /<span class="cl-old">Prepared for Acme Dental by Northlight[^<]*<\/span><span class="nl-only">Prepared by Northlight[^<]*<\/span>/
  );
  const plain = proposalHtml({
    branding,
    proposal: { title: "Plan", clientName: "Acme Dental", items, priceCents: 100, currency: "USD" }
  });
  assert.match(plain, /<p class="client-line">Prepared for Acme Dental by Northlight[^<]*<\/p>/);
});

test("the client report drops empty columns, doubled headings and the repeated plan, and names the agency in the footer", () => {
  const html = buildWhiteLabelReportHtml({
    report: {
      url: "https://acme.example/",
      score: 70,
      scannedAt: "2026-12-20T10:00:00.000Z",
      summary: { critical: 1, warnings: 0, notices: 0, pagesScanned: 1 },
      findings: [{ title: "Pages without a title", severity: "critical", pageUrl: "https://acme.example/blog/a" }],
      repairPlan: [{ title: "Pages without a title", fix: "Add one." }],
      pageSummaries: [{ url: "https://acme.example/blog/a", critical: 1 }]
    },
    branding: { agencyName: "Northlight" }
  });
  const table = html.slice(html.indexOf('<table class="pages-table">'), html.indexOf("</table>"));
  assert.doesNotMatch(table, /<th>(Status|Score|Title|H1)<\/th>/, "columns with no values are left out");
  assert.match(table, /<span class="nl-only">\/blog\/a<\/span>/, "the new look shows the path, not the full URL");
  assert.match(
    html,
    /<p class="eyebrow cl-old">[^<]*<\/p>\s*<h2>/,
    "eyebrows that repeat the heading are old-look only"
  );
  assert.match(
    html,
    /<section class="section cl-old">\s*<div class="section-title">\s*<p class="eyebrow cl-old">Action plan/
  );
  assert.match(
    html,
    /<footer><span>Northlight · SEO audit report<\/span><span>Scanned 20 Dec 2026<\/span><\/footer>/,
    "both looks (and so the PDF) name the agency and use the short day"
  );
  assert.doesNotMatch(html, /Prepared for your team/);
});

test("client report findings name their pages, colour severities, fold the lead-in and drop internal counts", () => {
  const html = buildWhiteLabelReportHtml({
    report: {
      url: "https://acme.example/",
      score: 70,
      scannedAt: "2026-12-20T10:00:00.000Z",
      summary: { critical: 1, warnings: 1, notices: 0, pagesScanned: 2, guardedFalsePositives: 4 },
      findings: [
        { title: "Pages without a title", severity: "critical", pageUrl: "https://acme.example/" },
        {
          title: "Images without alt text",
          severity: "warning",
          pageUrl: "https://acme.example/a",
          pages: [
            "https://acme.example/a",
            "https://acme.example/b",
            "https://acme.example/c",
            "https://acme.example/d"
          ]
        }
      ],
      repairPlan: [
        { title: "Pages without a title", fix: "Add one.", estimatedEffort: "15-30 min", workType: "content" },
        { title: "Images without alt text", fix: "Describe them." }
      ],
      pageSummaries: [{ url: "https://acme.example/a", critical: 1, score: 60 }]
    },
    branding: { agencyName: "Northlight" }
  });
  assert.match(html, /<span class="nl-only">Page: Home page<\/span>/, "the home page reads as Home page");
  assert.match(html, /<span class="nl-only">Pages: \/a, \/b, \/c \+1<\/span>/, "several pages are listed compactly");
  assert.match(html, /<span class="badge badge-critical">/);
  assert.match(html, /<span class="badge badge-warning">/);
  assert.match(CLIENT_LOOK_CSS, /\.badge-critical \{[^}]*#c23a2f/);
  assert.match(CLIENT_LOOK_CSS, /\.badge-warning \{[^}]*#c27a12/);
  assert.match(
    html,
    /<section class="section cl-lead cl-pdf-moved">\s*<div class="section-title cl-old">/,
    "the new look drops the doubled heading"
  );
  assert.match(html, /<th class="cl-num">Score<\/th>/);
  assert.match(html, /<td class="cl-num">60<\/td>/);
  assert.match(html, /<span>15–30 min · Content<\/span>/);
  assert.doesNotMatch(html, /\| review|15-30 min/, "no made-up effort line");
  assert.doesNotMatch(html, /False alarms filtered/);
  for (const language of ["es", "de", "fr", "pt"]) {
    assert.notEqual(
      clientText(language, "onPage", { pages: "/" }),
      clientText("en", "onPage", { pages: "/" }),
      language
    );
  }
});

test("new-look report: home page label, PDF in the cover beside the summary, no list-less confirm copy", () => {
  const report = {
    url: "https://acme.example/",
    score: 70,
    summary: { critical: 1, warnings: 0, pagesScanned: 3 },
    findings: [{ title: "Broken links", severity: "critical", fix: "Fix them.", pageUrl: "https://acme.example/" }]
  };
  const html = buildWhiteLabelReportHtml({ report, branding: { agencyName: "Northlight" }, share: { id: "s1" } });
  assert.notEqual(clientText("de", "homePage"), clientText("en", "homePage"));
  assert.doesNotMatch(html, /listed here/, "confirm copy does not point at a list the page doesn't show");
  assert.match(html, /Every broken link the audit found now loads/);
  assert.match(
    html,
    /<section class="section cl-lead cl-pdf-moved">/,
    "the lead with the summary sentence is hidden in the new look"
  );
  assert.match(html, /<p class="cl-old" data-speak>The audit reviewed/, "the summary sentence stays in the old look");
  assert.match(
    html,
    /<section class="cover">\s*<div>[\s\S]*?<p class="cl-head-actions nl-only print-hidden"><a href="\/r\/s1\.pdf">Download PDF<\/a><button type="button" data-listen data-stop-label="Stop" aria-pressed="false" hidden>Listen to the summary<\/button><\/p>\s*<\/div>\s*<aside class="score-card">/,
    "the PDF button sits in the cover, not mid-page above the findings"
  );
  assert.equal(html.match(/class="cl-head-actions/g).length, 1);
  assert.match(CLIENT_LOOK_CSS, /\.cl-pdf-moved \{ display: none; \}/);
  assert.doesNotMatch(html, /Source: site crawl/);
});

test("the pages table sorts by problems, keeps numbers on one line and drops text columns on phones", () => {
  const page = (path, critical, warnings) => ({
    url: `https://a.example${path}`,
    status: 200,
    score: 60,
    critical,
    warnings,
    notices: 0,
    title: "A long page title",
    h1: "Heading"
  });
  const report = {
    url: "https://a.example/",
    score: 70,
    pageSummaries: [page("/one", 0, 1), page("/two", 2, 1), page("/three", 1, 0)]
  };
  const html = buildWhiteLabelReportHtml({ report, branding });
  const rows = [...html.matchAll(/<span class="nl-only">(\/\w+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(rows, ["/two", "/one", "/three"]);
  assert.match(
    html,
    /<th class="cl-num cl-phone-hide">Status<\/th><th class="cl-num">Score<\/th><th class="cl-num cl-problems">Problems<\/th><th class="cl-phone-hide">Title<\/th><th class="cl-phone-hide">H1<\/th>/
  );
  assert.match(CLIENT_LOOK_CSS, /\.pages-table \.cl-num \{ white-space: nowrap; width: auto; \}/);
  assert.match(CLIENT_LOOK_CSS, /\.pages-table \.cl-problems \{ padding-inline-end: 16px; \}/);
  const phone = CLIENT_LOOK_CSS.slice(CLIENT_LOOK_CSS.indexOf("@media (max-width: 640px)"));
  assert.match(phone, /\.pages-table \.cl-phone-hide \{ display: none; \}/);
});

test("printed reports let long sections break between rows and show page paths", () => {
  const report = { url: "https://a.example/", score: 70, pageSummaries: [{ url: "https://a.example/x", critical: 1 }] };
  const html = buildWhiteLabelReportHtml({ report, branding });
  const print = html.slice(html.indexOf("@media print"));
  assert.match(print, /\.section:has\(table, \.finding-list\) \{ break-inside: auto; \}/);
  assert.match(print, /tr, \.finding \{ break-inside: avoid; \}/);
  assert.doesNotMatch(html, /page-break|break-before: page/, "no section is forced onto a new page");
  assert.match(print, /\.section-title, h2, h3 \{ break-after: avoid; \}/, "headings stay with their first row");
  assert.match(print, /\.pages-table td \.cl-old \{ display: none; \}/);
  assert.match(print, /\.pages-table td \.nl-only \{ display: inline; \}/);
  assert.match(print, /\.pages-table \.cl-num \{ text-align: end;/);
  assert.match(
    print,
    /\.pages-table tbody:is\(\.pages-lead, \.pages-tail\) \{ break-inside: avoid; \}/,
    "the first and last two rows are kept together, which Chromium honours on a tbody but not on break-before of a tr"
  );
  assert.doesNotMatch(print, /tr:nth-last-child/);
  const tbodies = (count) => {
    const pageSummaries = Array.from({ length: count }, (_, i) => ({ url: `https://a.example/p${i}`, critical: 1 }));
    const table = buildWhiteLabelReportHtml({ report: { ...report, pageSummaries }, branding });
    return table
      .slice(table.indexOf('<table class="pages-table">'))
      .split("</table>")[0]
      .split("<tbody")
      .slice(1)
      .map((part) => [part.slice(0, part.indexOf(">")).trim(), part.split("<tr>").length - 1]);
  };
  assert.deepEqual(tbodies(9), [
    ['class="pages-lead"', 2],
    ["", 5],
    ['class="pages-tail"', 2]
  ]);
  assert.deepEqual(tbodies(5), [
    ['class="pages-lead"', 2],
    ["", 1],
    ['class="pages-tail"', 2]
  ]);
  assert.deepEqual(tbodies(4), [['class="pages-tail"', 4]], "a short table stays whole");
  assert.deepEqual(tbodies(1), [['class="pages-tail"', 1]]);
  assert.match(print, /\.section-title \{ break-inside: avoid; \}/, "an eyebrow never sits alone under its page");
  assert.match(print, /\.meta-grid\.cl-history \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\); \}/);
  const history = buildWhiteLabelReportHtml({
    report: { ...report, reportDelta: { status: "ready", summary: { scoreDelta: 5 } } },
    branding
  });
  assert.match(history, /<h2>Score improved by 5 points<\/h2>/);
  assert.doesNotMatch(history, /class="meta-grid cl-history"/, "a lone score-change tile repeats the heading");
  const withFixed = buildWhiteLabelReportHtml({
    report: { ...report, reportDelta: { status: "ready", summary: { scoreDelta: 5, fixedIssuesCount: 2 } } },
    branding
  });
  const tiles = withFixed.slice(withFixed.indexOf('class="meta-grid cl-history"')).split("</section>")[0];
  assert.match(tiles, /Score change/);
  assert.match(tiles, /Fixed/);
  assert.doesNotMatch(tiles, /New|Still open|Issue change/, "missing counts are left out, not drawn as 0");
  const noTiles = buildWhiteLabelReportHtml({
    report: { ...report, reportDelta: { status: "ready", summary: {} } },
    branding
  });
  assert.doesNotMatch(noTiles, /class="meta-grid cl-history"/, "no numbers, no tile row");
  assert.match(print, /\.section\.cl-delta \{ break-inside: auto; \}/);
  assert.match(print, /\.cl-delta > p:has\(\+ \.cl-history\) \{ break-after: avoid; \}/);
  assert.match(print, /\.cl-history \{ break-inside: avoid; \}/, "audit history heading and tiles stay together");
  assert.match(history, /<section class="section cl-delta">/);
  const phone = history.slice(history.indexOf("@media screen and (max-width: 780px)"));
  assert.match(phone, /\.meta-grid\.cl-history \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \}/);
  assert.match(phone, /\.cl-history \.metric \{ grid-column: span 2; \}/);
  assert.match(phone, /\.cl-history \.metric:nth-child\(n \+ 4\) \{ grid-column: span 3; \}/, "phones show 3 then 2");
  assert.match(CLIENT_LOOK_CSS, /\.meta-grid\.cl-history \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\); \}/);
  const newPhone = CLIENT_LOOK_CSS.slice(CLIENT_LOOK_CSS.indexOf("@media screen and (max-width: 780px)"));
  assert.match(newPhone, /\.meta-grid\.cl-history \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \}/);
});

test("client form errors sit under the field, are announced and mark the field invalid", () => {
  const locked = buildWhiteLabelReportHtml({
    branding,
    locked: true,
    share: { id: "s1", passwordHint: "Phone" },
    error: "That password didn't work."
  });
  assert.match(
    locked,
    /<input id="report-password"[^>]* aria-invalid="true" aria-describedby="report-password-hint report-password-error" \/>/
  );
  assert.match(locked, /<p class="error" id="report-password-error" role="alert">/);
  const plain = buildWhiteLabelReportHtml({ branding, locked: true, share: { id: "s1" } });
  assert.doesNotMatch(plain, /<input id="report-password"[^>]*aria-/);
  const login = portalLoginHtml({ branding, action: "/portal/x/login", error: "Enter your email." });
  assert.match(login, /<input id="portal-email"[^>]* aria-invalid="true" aria-describedby="portal-email-error" \/>/);
  assert.match(login, /<p class="error" id="portal-email-error" role="alert">Enter your email\.<\/p>/);
  const expired = portalLoginHtml({
    branding,
    action: "/portal/x/login",
    notice: "That link expired. Enter your email to get a new one."
  });
  assert.match(
    expired,
    /<p class="notice" role="status">That link expired\. Enter your email to get a new one\.<\/p>\s*<label for="portal-email">/,
    "an expired link is a neutral notice above the field"
  );
  assert.match(expired, /<input id="portal-email" [^>]*required \/>/, "the email field is not marked as an error");
  assert.doesNotMatch(expired, /<p class="error"/);
  assert.match(CLIENT_LOOK_CSS, /:is\(\.portal-form, \.password-form\) button \{ margin-top: 4px; order: 1; \}/);
  assert.match(CLIENT_LOOK_CSS, /\.error \{ color: #b3261e !important; font-size: 13px; font-weight: 500;/);
  assert.match(CLIENT_LOOK_CSS, /input\[aria-invalid="true"\] \{ border-color: #b3261e; \}/);
});

test("portal pages call themselves the client portal, not a report", async () => {
  const { portalHomeHtml, portalMessageHtml } = await import("../shared/agency-kit.js");
  const plain = { agencyName: "Northlight" };
  const pages = [
    portalLoginHtml({ branding: plain, action: "/portal/x/login" }),
    portalHomeHtml({ branding: plain, base: "/portal/x", email: "a@b.example", clients: [] }),
    portalMessageHtml({ branding: plain, title: "Portal not found", message: "Ask." })
  ];
  for (const html of pages) assert.match(html, /<span class="nl-only">Client portal<\/span>/);
  const de = portalLoginHtml({ branding: plain, action: "/p", locale: { language: "de" } });
  assert.match(de, /<span class="nl-only">Kundenportal<\/span>/);
  const gone = portalMessageHtml({ branding: plain, title: "Gone", message: "Ask.", label: "Proposal" });
  assert.match(gone, /<span class="nl-only">Proposal<\/span>/);
  assert.doesNotMatch(gone, /class="cl-again"/, "pages without a way back add no link");
  const back = portalMessageHtml({ branding: plain, title: "Gone", message: "Ask.", action: { href: "/portal/x" } });
  assert.match(back, /<p>Ask\.<\/p><p class="cl-again"><a href="\/portal\/x">Back to your reports<\/a><\/p>/);
  const backDe = portalMessageHtml({
    branding: plain,
    title: "Gone",
    message: "Ask.",
    locale: { language: "de" },
    action: { href: "/portal/x" }
  });
  assert.match(backDe, />Zurück zu Ihren Berichten<\/a>/);
  assert.equal(clientText("en", "reportUnavailable"), "This report isn’t available");
  assert.equal(clientText("de", "reportUnavailable"), clientText("de", "goneTitle"));
});

test("phones get a full-width Book a call button and domains that don't split at the dot", () => {
  const phone = CLIENT_LOOK_CSS.slice(CLIENT_LOOK_CSS.indexOf("@media (max-width: 640px)"));
  assert.match(phone, /\.actions \.cta \{ justify-content: center; width: 100%; \}/);
  const html = buildWhiteLabelReportHtml({
    branding,
    report: { url: "https://brightsmilefamilydental.example/", score: 70 }
  });
  assert.match(html, /<h1 class="long-title" data-domain style="--cl-len: 31">/);
  assert.match(phone, /\.cover h1\[data-domain\] \{[^}]*white-space: nowrap; \}/);
  assert.match(CLIENT_LOOK_CSS, /\.client-host \{[^}]*white-space: nowrap; \}/);
});

test("shared report links carry an agency-branded preview card, and locked ones say nothing about the site", () => {
  const brand = { ...branding, logoUrl: "https://cdn.northlight.example/logo.png" };
  const report = { url: "https://acme.example/", score: 71, scannedAt: "2026-12-20T10:00:00.000Z" };
  const share = { id: "s1", clientName: "Acme Dental" };
  const open = buildWhiteLabelReportHtml({
    report,
    branding: brand,
    share,
    origin: "https://reports.northlight.example"
  });
  const head = open.slice(0, open.indexOf("</head>"));
  assert.match(head, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(head, /<meta property="og:type" content="website" \/>/);
  assert.match(head, /<meta property="og:site_name" content="Northlight Digital" \/>/);
  assert.match(head, /<meta property="og:title" content="SEO audit report for acme\.example" \/>/);
  assert.match(head, /<meta property="og:description" content="Score 71\/100 · checked 20 Dec 2026" \/>/);
  assert.match(open, /Site crawl · 20 Dec 2026/, "the preview date reads like the page's own date");
  assert.match(head, /<meta property="og:url" content="https:\/\/reports\.northlight\.example\/r\/s1" \/>/);
  assert.match(head, /<meta property="og:image" content="https:\/\/cdn\.northlight\.example\/logo\.png" \/>/);
  assert.match(head, /<meta name="twitter:card" content="summary" \/>/);
  const noLogo = buildWhiteLabelReportHtml({ report, branding: { ...branding, logoUrl: "/logo.png" }, share });
  assert.doesNotMatch(noLogo, /og:image|og:url/, "relative logos and unknown origins are left out");
  const de = buildWhiteLabelReportHtml({ report, branding, share, locale: { language: "de" } });
  assert.match(de, /<meta property="og:title" content="SEO-Auditbericht für acme\.example" \/>/);
  const metaOf = (html) =>
    html
      .slice(0, html.indexOf("</head>"))
      .match(/<meta (property="og|name="twitter)[^>]*>/g)
      .join("\n");
  const locked = metaOf(buildWhiteLabelReportHtml({ report, branding: brand, share, locked: true }));
  const gone = metaOf(
    buildWhiteLabelReportHtml({ report, branding: brand, share, locked: true, gone: true, error: "Gone." })
  );
  for (const meta of [locked, gone]) {
    assert.match(meta, /og:title" content="SEO audit report"/);
    assert.doesNotMatch(meta, /acme|Acme|71/);
    assert.match(meta, /twitter:card/);
  }
  assert.match(locked, /og:description" content="A report shared by Northlight Digital\."/);
  assert.match(gone, /og:description" content="This report isn’t available"/, "a dead link's card says it is dead");
  assert.doesNotMatch(gone, /A report shared by/);
});

test("a German proposal labels the score move in markup and prices in German", () => {
  const html = proposalHtml({
    branding,
    locale: { language: "de", locale: "de", timeZone: "Europe/Berlin" },
    proposal: { title: "Plan", host: "a.example", score: 71, projectedScore: 88, items: [], priceCents: 120000 }
  });
  assert.doesNotMatch(CLIENT_LOOK_CSS, /content: "Score now/, "no English label hidden in the stylesheet");
  assert.match(html, /<span class="nl-only cl-move-label" aria-hidden="true">Score jetzt und nach der Arbeit<\/span>/);
  const booked = proposalHtml({
    branding,
    locale: { language: "de", locale: "de", timeZone: "Europe/Berlin" },
    proposal: {
      title: "Plan",
      items: [],
      bookingUrl: "https://cal.example/x",
      nextStepOn: "2027-01-08"
    },
    now: Date.parse("2026-12-20T00:00:00Z")
  });
  assert.match(
    booked,
    /<span class="nl-only cl-book-by">[^<]*8\. Jan\. 2027<\/span>/,
    "same short date as report and portal"
  );
  assert.doesNotMatch(booked, /cl-book-by">[^<]*08\.01\.2027/);
  const stepped = proposalHtml({
    branding,
    locale: { language: "de", locale: "de", timeZone: "Europe/Berlin" },
    proposal: { title: "Plan", items: [], nextStepOn: "2027-01-08" },
    now: Date.parse("2026-12-20T00:00:00Z")
  });
  assert.match(stepped, /<span class="nl-only">[^<]*8\. Jan\. 2027<\/span>/);
  assert.match(html, /<strong>1\.200\s\$<\/strong>/u);
  assert.doesNotMatch(html, /\$1,200/);
  const english = proposalHtml({
    branding,
    proposal: { title: "Plan", host: "a.example", score: 71, projectedScore: 88, items: [], priceCents: 120000 }
  });
  assert.match(english, />Score now and after the work</);
  assert.match(english, /<strong>\$1,200<\/strong>/);
});

test("the dead shared brief page is a centred card like the dead report and proposal links in the new look", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../src/pages/brief/brief-new.css", import.meta.url), "utf8");
  const jsx = await readFile(new URL("../src/pages/brief/SharedBrief.jsx", import.meta.url), "utf8");
  const rule = (selector) =>
    css.match(new RegExp(`\n${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] || "";
  const head = rule(':root[data-look="new"] .shared-brief-gone .shared-brief-head');
  assert.match(head, /justify-content: center;/);
  assert.match(head, /justify-self: center;/);
  const phone = css.slice(css.indexOf("@media (max-width: 720px)"));
  assert.match(
    phone,
    /\.shared-brief-gone \.shared-brief-head \{\s*justify-content: flex-start;\s*justify-self: stretch;/,
    "on a phone the logo lines up with the left-aligned heading, like the dead proposal and report pages"
  );
  const card = rule(':root[data-look="new"] .shared-brief-unavailable');
  for (const decl of [
    "margin-inline: auto;",
    "max-width: 400px;",
    "border: 1px solid var(--line);",
    "border-radius: 10px;",
    "padding: 28px;"
  ]) {
    assert.ok(card.includes(decl), decl);
  }
  assert.doesNotMatch(card, /justify-items: start|padding: 0;/);
  assert.match(
    CLIENT_LOOK_CSS,
    /> section \{ border: 1px solid var\(--line\); border-radius: 10px;[^}]*max-width: 400px; padding: 28px;/
  );
  const unavailable = jsx.slice(
    jsx.indexOf('<section className="shared-brief-unavailable">'),
    jsx.indexOf("</section>", jsx.indexOf("shared-brief-unavailable"))
  );
  assert.doesNotMatch(unavailable, /<a |Go to SEO Fix Kit/, "no link out to the marketing site");
});

test("a portal report without a share link prints from the cover, not from a lone button between rules", () => {
  const report = {
    url: "https://acme.example/",
    score: 70,
    summary: { critical: 1, pagesScanned: 3 },
    findings: [{ title: "Broken links", severity: "critical", fix: "Fix them.", pageUrl: "https://acme.example/" }]
  };
  const portal = buildWhiteLabelReportHtml({ report, branding });
  assert.match(
    portal,
    /<p class="cl-head-actions nl-only print-hidden"><button type="button" data-print>Print or save PDF<\/button><button type="button" data-listen data-stop-label="Stop" aria-pressed="false" hidden>Listen to the summary<\/button><\/p>/
  );
  assert.match(portal, /<section class="section cl-lead cl-pdf-moved">/);
  assert.match(portal, /querySelectorAll\("\[data-print\]"\)\.forEach/, "both print buttons work");
  assert.match(CLIENT_LOOK_CSS, /\.cl-head-actions :is\(a, button\) \{/);
  const shared = buildWhiteLabelReportHtml({ report, branding, share: { id: "s1" } });
  assert.match(
    shared,
    /<p class="cl-head-actions nl-only print-hidden"><a href="\/r\/s1\.pdf">Download PDF<\/a><button type="button" data-listen data-stop-label="Stop" aria-pressed="false" hidden>Listen to the summary<\/button><\/p>/
  );
});

test("German score counts and the section legend keep each count and each colour key on one line", async () => {
  const { clientReportTopHtml } = await import("../shared/client-look-blocks.js");
  const top = clientReportTopHtml({
    t: clientTranslator("de"),
    pagesScanned: 8,
    report: {
      score: 71,
      summary: { critical: 2, warnings: 4, notices: 1 },
      pageSummaries: [{ url: "https://a.example/blog/1", critical: 1 }, { url: "https://a.example/team/1" }]
    }
  });
  assert.match(
    top,
    /<span class="cl-counts"><span class="cl-count">2 kritisch ·<\/span> <span class="cl-count">4 Warnungen ·<\/span> <span class="cl-count">1 Hinweis<\/span><\/span>/
  );
  assert.match(top, /<span class="cl-key-item"><i class="cl-sq cl-clean"><\/i>Keine Probleme<\/span>/);
  assert.equal(top.match(/class="cl-key-item"/g)?.length, 4);
  assert.match(CLIENT_LOOK_CSS, /\.cl-count \{ white-space: nowrap; \}/);
  assert.match(
    CLIENT_LOOK_CSS,
    /\.cl-key-item \{ align-items: center; display: inline-flex; gap: 4px; white-space: nowrap; \}/
  );
});

test("a report with no per-page results leaves out the pages section instead of an empty heading", () => {
  for (const language of ["en", "de"]) {
    const t = clientTranslator(language);
    const empty = buildWhiteLabelReportHtml({
      branding,
      share: { locale: { language } },
      report: { url: "https://a.example/", score: 70, findings: [] }
    });
    assert.ok(!empty.includes(`<h2>${t("pagesChecked")}</h2>`), language);
    assert.ok(!empty.includes(t("noPages")), language);
    const withPages = buildWhiteLabelReportHtml({
      branding,
      share: { locale: { language } },
      report: {
        url: "https://a.example/",
        score: 70,
        findings: [],
        pages: [{ url: "https://a.example/", status: 200 }]
      }
    });
    assert.ok(withPages.includes(`<h2>${t("pagesChecked")}</h2>`), language);
  }
});

test("the pages table names the home page the way the findings do", () => {
  for (const language of ["en", "de"]) {
    const t = clientTranslator(language);
    const html = buildWhiteLabelReportHtml({
      branding,
      share: { locale: { language } },
      report: {
        url: "https://a.example/",
        score: 70,
        findings: [],
        pages: [
          { url: "https://a.example/", status: 200 },
          { url: "https://a.example/about", status: 200 }
        ]
      }
    });
    assert.ok(html.includes(`<span class="nl-only">${t("homePage")}</span>`), language);
    assert.ok(!html.includes('<span class="nl-only">/</span>'), language);
    assert.ok(html.includes('<span class="nl-only">/about</span>'), language);
  }
});

test("the client report offers a spoken summary only where the browser can speak, in the report's language", () => {
  const report = {
    url: "https://acme.example/",
    score: 70,
    summary: { critical: 1, pagesScanned: 3 },
    findings: [{ title: "Broken links", severity: "critical", fix: "Fix them.", pageUrl: "https://acme.example/" }]
  };
  const html = buildWhiteLabelReportHtml({ report, branding: { agencyName: "Northlight" }, share: { id: "s1" } });
  assert.match(html, /data-listen data-stop-label="Stop" aria-pressed="false" hidden>Listen to the summary</);
  assert.match(html, /\[data-listen\]\[hidden\] \{ display: none !important; \}/, "hidden until the script shows it");
  assert.match(
    html,
    /if \(!buttons\.length \|\| !voice \|\| typeof SpeechSynthesisUtterance === "undefined"\) return;/
  );
  assert.match(html, /line\.lang = document\.documentElement\.lang/);
  assert.match(html, /replace\(\/\\s\+\/g, " "\)/, "the whitespace pattern survives the template");
  assert.match(html, /<h2 data-speak>/);
  for (const language of ["de", "ja", "ar"]) {
    assert.notEqual(clientText(language, "listenSummary"), clientText("en", "listenSummary"), language);
  }
});
