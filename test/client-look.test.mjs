import assert from "node:assert/strict";
import test from "node:test";
import { portalLoginHtml, proposalHtml } from "../shared/agency-kit.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { CLIENT_LOOK_CSS, CLIENT_LOOK_SCRIPT } from "../shared/client-look.js";
import { clientText } from "../shared/client-locale.js";

const branding = { agencyName: "Northlight Digital", brandColor: "#5b3cc4", accentColor: "#d9488f" };

test("client pages carry the new look only behind the browser's own preview, never a link", () => {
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
    assert.doesNotMatch(html, /<html[^>]*data-look/);
  }
});

test("the new-look report top shows score, change, sections and the first fixes, hidden until the look is on", async () => {
  const { clientReportTopHtml, clientPortalSiteHtml, shortClientDate } =
    await import("../shared/client-look-blocks.js");
  const t = (key) => ({ seoScore: "SEO score", notScored: "Not scored", openReport: "Open report" })[key] || key;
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
      repairPlan: [
        { title: "Missing title on /blog/1", scoreGain: 8, severity: "critical" },
        { title: "Missing title on /blog/2", scoreGain: 8, severity: "critical" },
        { title: "Missing title on home", scoreGain: 8, severity: "critical" },
        { title: "Slow image", scoreGain: 2, severity: "warning" }
      ]
    }
  });
  assert.match(top, /class="cl-top nl-only"/);
  assert.match(top, /−3 since 6 Dec/);
  assert.match(top, /1 critical · 2 warnings/);
  assert.match(top, /38 pages checked, of up to 50 allowed for this audit/);
  assert.match(top, /\/blog<\/span>/);
  assert.equal(top.match(/Missing title</g)?.length, 1);
  assert.doesNotMatch(top, /Missing title on home/);
  assert.match(top, /\+8 points/);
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
    t: (key) => key
  });
  assert.match(html, /Progress includes 1 older audit whose report has expired\./);
  const many = clientPortalSiteHtml({
    client: { implementation: { audits: 4 }, reports: [{ id: "a", score: 88, createdAt: "2026-12-20T00:00:00Z" }] },
    base: "/portal/x",
    locale: "en",
    t: (key) => key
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

test("a proposal in the new look fills its stats row, capitalises severity and says the booking step once", () => {
  const items = [
    { title: "Titles", severity: "critical", area: "Content" },
    { title: "Alt text", severity: "warning", area: "Content" }
  ];
  const base = { title: "Plan", host: "a.example", items, priceCents: 120000, currency: "USD" };
  const booked = { ...base, score: 71, projectedScore: 88, bookingUrl: "https://cal.example/x" };
  const html = proposalHtml({ branding, proposal: booked });
  assert.match(html, /<div class="nl-only metric"><strong>\$1,200<\/strong><span>Price<\/span><\/div>/);
  assert.doesNotMatch(html, /Score gain/, "the stats row doesn't repeat the score hero");
  assert.match(html, /<span class="cl-sev">critical<\/span>/);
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
  assert.match(flat, /<div class="nl-only metric"><strong>\$1,200<\/strong><span>Price<\/span><\/div>/);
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
    /<section class="section cl-lead">\s*<div class="section-title cl-old">/,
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

test("new-look report: home page label, PDF beside the findings heading, no list-less confirm copy", () => {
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
  assert.match(html, /<p class="cl-old">The audit reviewed/, "the summary sentence stays in the old look");
  assert.match(
    html,
    /<div class="section-title cl-head-row">[\s\S]*?<p class="cl-head-actions nl-only print-hidden"><a href="\/r\/s1\.pdf">Download PDF<\/a>/
  );
  assert.match(CLIENT_LOOK_CSS, /\.cl-pdf-moved \{ display: none; \}/);
  assert.doesNotMatch(html, /Source: site crawl/);
});
