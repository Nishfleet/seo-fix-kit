import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  CLIENT_LANGUAGES,
  clientText,
  clientTranslator,
  formatClientDate,
  htmlLangAttributes,
  isLocalSendHour,
  localSendTime
} from "../shared/client-locale.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { intakeHtml, portalHomeHtml, proposalHtml } from "../shared/agency-kit.js";
import { portalDiscussionHtml, withPortalDiscussion } from "../shared/comments.js";
import { shortClientDate } from "../shared/client-look-blocks.js";
import { escapeHtml } from "../shared/html.js";
import { emailPasteLinkLine } from "../shared/email-layout-text.js";
import { buildClientReportEmail } from "../worker/lib/client-reports.js";
import { buildWinBack, localizeEmail, sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import {
  nextScheduledRun,
  scheduleLeadMinutes,
  SCHEDULE_LEAD_WINDOW_MINUTES
} from "../worker/lib/workspace-settings.js";
import { hmacSha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@acme.dev";
const PORTAL_ID = "0123456789abcdef";
const DAY = 86_400_000;
const now = () => new Date().toISOString();
const later = (days) => new Date(Date.now() + days * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const sha = (value) => createHash("sha256").update(value).digest("hex");

const REPORT = {
  url: "https://client.example/",
  score: 62,
  scannedAt: "2026-12-05T02:30:00Z",
  summary: { critical: 1, warnings: 1, notices: 0, pagesScanned: 3 },
  findings: [
    { severity: "critical", title: "Missing title", fix: "Add a title." },
    { severity: "warning", title: "Missing structured data", fix: "Add JSON-LD." }
  ],
  repairPlan: [{ severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 12 }]
};

function visibleText(html) {
  let out = "";
  let skip = "";
  for (const part of html.split("<")) {
    const end = part.indexOf(">");
    if (end === -1) {
      if (!skip) out += part;
      continue;
    }
    const tag = part.slice(0, end).trim().toLowerCase();
    const name = tag.replace(/^\//, "").split(/[\s/]/)[0];
    if (skip) {
      if (tag.startsWith("/") && name === skip) {
        skip = "";
        out += ` ${part.slice(end + 1)}`;
      }
      continue;
    }
    if (name === "style" || name === "script") {
      skip = name;
      continue;
    }
    out += ` ${part.slice(end + 1)}`;
  }
  return out.replace(/\s+/g, " ");
}

function portalWorld({ clientLanguage = null, clientZone = null, workspace = null } = {}) {
  const db = createTestD1();
  const sessionToken = randomBytes(32).toString("hex");
  const portalToken = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha(sessionToken),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  db.insert("audit_reports", {
    id: "client-report-0001",
    url: REPORT.url,
    origin: "https://client.example",
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: "2026-12-05T02:30:00.000Z",
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: later(30)
  });
  db.insert("agency_clients", {
    owner_email: OWNER,
    host: "client.example",
    name: "Client Co",
    language: clientLanguage,
    time_zone: clientZone,
    created_at: now(),
    updated_at: now()
  });
  if (workspace) {
    db.insert("workspace_settings", { owner_email: OWNER, ...workspace, created_at: now(), updated_at: now() });
  }
  db.insert("agency_portals", { owner_email: OWNER, id: PORTAL_ID, created_at: now() });
  db.insert("client_portal_users", {
    id: "pu-1",
    owner_email: OWNER,
    host: "client.example",
    email: "boss@client.example",
    created_at: now()
  });
  db.insert("client_portal_tokens", {
    token_hash: sha(portalToken),
    owner_email: OWNER,
    email: "boss@client.example",
    kind: "session",
    expires_at: later(1),
    created_at: now()
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const portal = async (path, { cookie = `sfk_portal=${portalToken}` } = {}) =>
    (await app.fetch(new Request(`${ORIGIN}/portal/${PORTAL_ID}${path}`, { headers: { cookie } }), env, ctx)).text();
  const call = (method, path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { cookie: `sfk_beta_session=${sessionToken}`, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, sent, portal, call, portalToken };
}

test("an Arabic client gets an RTL portal, report and invite email", async () => {
  const { portal, call, sent, env } = portalWorld({ clientLanguage: "ar" });
  const home = await portal("");
  assert.match(home, /<html lang="ar" dir="rtl"[ >]/);
  assert.ok(home.includes(clientText("ar", "yourReports")));
  assert.ok(home.includes("الدرجة 62/100"));

  const report = await portal("/reports/client-report-0001");
  assert.match(report, /<html lang="ar" dir="rtl"[ >]/);
  assert.ok(report.includes(clientText("ar", "reportEyebrow")));
  assert.ok(report.includes(clientText("ar", "preparedFor", { name: "Client Co" })));
  assert.ok(report.includes("padding-inline-start"));

  await call("POST", "/api/agency/clients/client.example/portal-users", { email: "cfo@client.example" });
  const invite = sent.find((message) => message.to === "cfo@client.example");
  assert.match(invite.html, /<html lang="ar" dir="rtl"/);
  assert.equal(invite.subject, clientText("ar", "inviteSubject", { agency: "SEO Fix Kit" }));
  assert.ok(invite.html.includes(clientText("ar", "pasteLink")), "invite button line is in Arabic");
  assert.ok(!invite.html.includes(emailPasteLinkLine()), "no English button line in the invite");

  const form = new URLSearchParams({ email: "cfo@client.example" });
  await app.fetch(
    new Request(`${ORIGIN}/portal/${PORTAL_ID}/login`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form
    }),
    env,
    ctx
  );
  const login = sent.filter((message) => message.to === "cfo@client.example").at(-1);
  assert.notEqual(login, invite, "the portal sign-in email was sent");
  assert.match(login.html, /<html lang="ar" dir="rtl"/);
  assert.ok(login.html.includes(clientText("ar", "pasteLink")), "sign-in button line is in Arabic");
  assert.ok(!login.html.includes(emailPasteLinkLine()), "no English button line in the sign-in email");
});

test("an expired portal sign-in link tells the client to enter their email for a new one, in every language", () => {
  assert.equal(clientText("en", "linkExpired"), "That link expired. Enter your email to get a new one.");
  const english = clientText("en", "linkExpired");
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    const line = clientText(language, "linkExpired");
    assert.ok(line && !/Ask for a new one/.test(line), language);
    const translated = clientText(language, "inviteCta") !== clientText("en", "inviteCta");
    if (translated) assert.notEqual(line, english, language);
  }
});

test(
  "portal invite and sign-in emails use the agency colour, and sign-in opens with a heading @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    const { db, env, call, sent } = portalWorld();
    db.insert("report_branding", {
      owner_email: OWNER,
      agency_name: "Northlight Digital",
      brand_color: "#5b3cc4",
      accent_color: "#d9488f",
      created_at: now(),
      updated_at: now()
    });
    await call("POST", "/api/agency/clients/client.example/portal-users", { email: "cfo@client.example" });
    const invite = sent.find((message) => message.to === "cfo@client.example");
    assert.match(invite.html, /class="sfk-btnb?" align="center" bgcolor="#5b3cc4"/);
    await app.fetch(
      new Request(`${ORIGIN}/portal/${PORTAL_ID}/login`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ email: "cfo@client.example" })
      }),
      env,
      ctx
    );
    const login = sent.filter((message) => message.to === "cfo@client.example").at(-1);
    assert.notEqual(login, invite);
    assert.match(login.html, /class="sfk-btnb?" align="center" bgcolor="#5b3cc4"/);
    assert.match(
      login.html,
      /letter-spacing:-0\.02em;line-height:30px;margin:0 0 14px">Sign in to Northlight Digital<\/p><table/
    );
    assert.match(
      login.html,
      /Sign in to Northlight Digital<\/p>.*class="sfk-btnb".*<p class="sfk-muted sfk-rule"[^>]*>The link works for 15 minutes\. If you didn&#39;t ask for it, ignore this email\./s,
      "the ignore-this line is a footnote under the button"
    );
    assert.equal(login.html.match(/The link works for/g)?.length, 1);
    assert.match(
      invite.html,
      /line-height:30px;margin:0 0 14px">Northlight Digital shared your SEO reports<\/p><p class="sfk-ink"/,
      "the invite opens with a heading"
    );
    assert.match(invite.html, />Sign in with <strong>cfo@client\.example<\/strong>\.<\/p>/);
    assert.match(invite.text, /^Sign in with cfo@client\.example\.$/m);
  }
);

test("every client report email puts the button's paste-link line in the client's language", () => {
  const report = {
    id: "rep-1",
    url: "https://client.example/",
    score: 81,
    findings: [{ severity: "critical" }],
    reportDelta: { status: "ready", summary: { scoreDelta: 6, fixedIssuesCount: 3 } }
  };
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    const message = buildClientReportEmail({
      report,
      branding: { agencyName: "Bright Agency" },
      clientName: "Sam",
      shareUrl: "https://reports.bright.example/r/s1",
      pdfUrl: "https://reports.bright.example/r/s1.pdf",
      unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/t",
      language
    });
    const line = clientText(language, "pasteLink");
    assert.ok(message.html.includes(line), language);
    if (line !== emailPasteLinkLine()) assert.ok(!message.html.includes(emailPasteLinkLine()), language);
  }
});

test("client count lines read as sentences with the right plural in every language", () => {
  const keys = {
    fixedLine: "count",
    openLine: "count",
    olderAudits: "count",
    aiTrafficTitle: "count",
    bandPages: "pages"
  };
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    for (const [key, name] of Object.entries(keys)) {
      for (const n of [1, 2, 5]) {
        const text = clientText(language, key, { [name]: n });
        assert.doesNotMatch(text, /[:：]\s*\d+\s*[.。।]?$/, `${language} ${key} ${n}: ${text}`);
      }
    }
    for (const n of [1, 2, 5]) {
      const line = clientText(language, "aiTrafficLine", { sessions: String(n), events: String(n) });
      assert.doesNotMatch(line, /[:：]\s*\d/, `${language} aiTrafficLine: ${line}`);
    }
  }
  assert.equal(clientText("de", "fixedLine", { count: 1 }), "1 Problem seit dem letzten Bericht behoben.");
  assert.equal(clientText("de", "fixedLine", { count: 2 }), "2 Probleme seit dem letzten Bericht behoben.");
  assert.equal(
    clientText("de", "openLine", { count: 1 }),
    "1 Problem ist noch offen, im Bericht nach Priorität sortiert."
  );
  assert.equal(
    clientText("de", "olderAudits", { count: 1 }),
    "Der Fortschritt enthält 1 älteres Audit, dessen Bericht abgelaufen ist."
  );
  assert.equal(clientText("pl", "openLine", { count: 3 }), "3 problemy nadal otwarte, według priorytetu w raporcie.");
  assert.equal(
    clientText("pl", "openLine", { count: 5 }),
    "5 problemów nadal otwartych, według priorytetu w raporcie."
  );
  assert.equal(clientText("ar", "fixedLine", { count: 2 }), "أُصلحت مشكلتان منذ التقرير السابق.");
  assert.equal(clientText("fr", "bandPages", { pages: 1 }), "1 page");
  assert.equal(clientText("de", "aiTrafficTitle", { count: "1,234" }), "1,234 Besuche über KI-Assistenten");
  const message = buildClientReportEmail({
    report: {
      ...REPORT,
      id: "rep-1",
      reportDelta: { status: "ready", summary: { scoreDelta: 4, fixedIssuesCount: 2 } }
    },
    branding: { agencyName: "Bright Agency" },
    shareUrl: "https://reports.bright.example/r/s1",
    language: "de"
  });
  const text = visibleText(message.html);
  assert.match(text, /2 Probleme seit dem letzten Bericht behoben\./);
  assert.match(text, /2 Probleme sind noch offen, im Bericht nach Priorität sortiert\./);
  assert.doesNotMatch(text, /behoben: \d|sortiert: \d/);
});

test("score block counts, pages checked and the printed summary read count first in every language", () => {
  const labelCount = /[\p{L}’)][ \u00a0]?[:：]\s*\d/u;
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    for (const n of [1, 2, 5]) {
      const lines = [
        ...["countCritical", "countWarnings", "countNotices"].map((key) => clientText(language, key, { count: n })),
        clientText(language, "pagesCheckedLine", { pages: n }),
        clientText(language, "pagesCheckedOf", { pages: n, max: 50 }),
        clientText(language, "summaryClean", { pages: n }),
        clientText(language, "summaryIssues", { pages: n, critical: n, warnings: n })
      ];
      for (const line of lines) {
        assert.ok(line.includes(String(n)) || language === "ar", `${language} ${n}: ${line}`);
        assert.doesNotMatch(line, labelCount, `${language} ${n}: ${line}`);
      }
    }
  }
  assert.equal(
    ["countCritical", "countWarnings", "countNotices"]
      .map((key, i) => clientText("de", key, { count: [2, 4, 1][i] }))
      .join(" · "),
    "2 kritisch · 4 Warnungen · 1 Hinweis"
  );
  assert.equal(clientText("de", "pagesCheckedOf", { pages: 8, max: 50 }), "8 von maximal 50 Seiten geprüft");
  assert.equal(clientText("pl", "countWarnings", { count: 5 }), "5 ostrzeżeń");
  assert.equal(clientText("pl", "pagesCheckedLine", { pages: 2 }), "Sprawdzono 2 strony");
  assert.equal(clientText("en", "countWarnings", { count: 5 }), "5 warnings");
  assert.equal(clientText("de", "pagesCheckedLine", { pages: 1200 }), "1.200 Seiten geprüft");
  for (const [language, sentence] of [
    ["de", "Das Audit hat 8 Seiten geprüft und 2 kritische Probleme sowie 1 Warnung gefunden."],
    ["es", "La auditoría revisó 8 páginas y encontró 2 problemas críticos y 1 advertencia."],
    ["fr", "L’audit a analysé 8 pages et a trouvé 2 problèmes critiques et 1 avertissement."]
  ]) {
    const html = buildWhiteLabelReportHtml({
      report: { ...REPORT, summary: { critical: 2, warnings: 1, notices: 0, pagesScanned: 8 } },
      branding: { agencyName: "Northlight" },
      locale: { language, locale: language, timeZone: "UTC" },
      pagesScanned: 8
    });
    assert.ok(visibleText(html).includes(sentence), `${language} printed summary`);
  }
  const french = buildClientReportEmail({
    report: { ...REPORT, id: "rep-1" },
    branding: { agencyName: "Bright Agency" },
    shareUrl: "https://reports.bright.example/r/s1",
    pdfUrl: "https://reports.bright.example/r/s1.pdf",
    unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/t",
    language: "fr"
  });
  assert.match(french.text, /Ouvrir le rapport : https:\/\/reports\.bright\.example\/r\/s1\n/);
  assert.match(french.text, /PDF : https:/);
  assert.doesNotMatch(french.text, /\S: https?:/);
  const english = buildClientReportEmail({
    report: { ...REPORT, id: "rep-1" },
    branding: { agencyName: "Bright Agency" },
    shareUrl: "https://reports.bright.example/r/s1",
    language: "en"
  });
  assert.match(english.text, /Open the report: https:\/\/reports\.bright\.example\/r\/s1\n/);
});

test("a client language and time zone saved in the agency page drive the report", async () => {
  const { call, portal } = portalWorld();
  const response = await call("PATCH", "/api/agency/clients/client.example", {
    language: "de",
    timeZone: "Asia/Kolkata"
  });
  assert.equal(response.status, 200);
  const listed = await (await call("GET", "/api/agency/clients")).json();
  assert.equal(listed.clients[0].language, "de");
  assert.equal(listed.clients[0].timeZone, "Asia/Kolkata");
  const report = await portal("/reports/client-report-0001");
  assert.match(report, /<html lang="de"[ >]/);
  assert.match(report, /Geprüft am 5\. Dez\. 2026</, "the footer uses the page's one short date");
  assert.match(report, /<h2>Fragen und Notizen<\/h2>/, "the portal route passes the client language to the discussion");
  assert.match(report, />Quelle: Website-Crawl · 5\. Dez\. 2026</);
  assert.equal((await call("PATCH", "/api/agency/clients/client.example", { timeZone: "Mars/Base" })).status, 400);
});

test("dates are formatted in the client locale and zone, with the zone named", () => {
  const at = "2026-12-05T02:30:00Z";
  assert.equal(formatClientDate(at, { locale: "en-GB", timeZone: "Asia/Kolkata" }), "5 Dec 2026, 08:00 GMT+5:30");
  assert.equal(formatClientDate(at, { locale: "de-DE", timeZone: "Asia/Kolkata" }), "05.12.2026, 08:00 GMT+5:30");
  assert.match(formatClientDate(at, { locale: "en-US", timeZone: "America/New_York" }), /Dec 4, 2026, 9:30\s?PM EST/);
  assert.match(formatClientDate(at, { locale: "en", timeZone: "Not/AZone" }), /2:30\s?AM UTC/);
  const html = buildWhiteLabelReportHtml({
    report: REPORT,
    locale: { language: "fr", locale: "fr-FR", timeZone: "Europe/Paris" }
  });
  assert.match(html, /<html lang="fr"[ >]/);
  assert.match(html, /Analysé le 5 déc\. 2026</);
});

test("scheduled emails go out at 08:00 in the owner's zone, not 08:00 UTC", async () => {
  assert.equal(isLocalSendHour("2030-01-15T02:30:00Z", "Asia/Kolkata"), true);
  assert.equal(isLocalSendHour("2030-01-15T08:00:00Z", "Asia/Kolkata"), false);
  assert.equal(localSendTime("2030-01-22T02:41:00Z", "Asia/Kolkata"), "2030-01-22T02:30:00.000Z");
  assert.equal(localSendTime("2030-07-01T15:00:00Z", "America/New_York"), "2030-07-01T12:00:00.000Z");

  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  db.insert("workspace_settings", {
    owner_email: "kolkata@acme.dev",
    time_zone: "Asia/Kolkata",
    locale: "en-IN",
    language: "en",
    created_at: now(),
    updated_at: now()
  });
  const at = (value) => new Date(value);
  for (const [id, owner] of [
    ["f1", "kolkata@acme.dev"],
    ["f2", "nozone@acme.dev"]
  ]) {
    db.insert("fix_requests", {
      id,
      report_id: `r-${id}`,
      owner_email: owner,
      target_url: "https://acme.dev/",
      target_host: "acme.dev",
      status: "delivered",
      is_test: 0,
      delivered_at: "2030-01-14T12:00:00.000Z",
      created_at: "2030-01-10T12:00:00.000Z",
      updated_at: "2030-01-14T12:00:00.000Z"
    });
  }
  const upsells = () => sent.filter((message) => message.headers?.["X-SEOFIXKIT-Tag"] === "pro-upsell");

  await sendLifecycleEmails(env, { now: at("2030-01-15T08:00:00Z") });
  assert.deepEqual(
    upsells().map((message) => message.to),
    ["nozone@acme.dev"]
  );
  await sendLifecycleEmails(env, { now: at("2030-01-16T02:30:00Z") });
  assert.deepEqual(
    upsells().map((message) => message.to),
    ["nozone@acme.dev", "kolkata@acme.dev"]
  );
  await sendLifecycleEmails(env, { now: at("2030-01-17T02:30:00Z") });
  assert.equal(upsells().length, 2);

  const schedule = { owner_email: "kolkata@acme.dev", target_host: "acme.dev", client_emails_json: "[]" };
  assert.equal(await nextScheduledRun(env, schedule, "2030-01-22T09:10:00Z"), "2030-01-22T02:30:00.000Z");
  const starts = [];
  for (const id of ["s-1", "s-2", "s-3", "s-4", "s-5", "s-6"]) {
    const next = await nextScheduledRun(env, { ...schedule, id }, "2030-01-22T09:10:00Z");
    assert.equal(Date.parse(next), Date.parse("2030-01-22T02:30:00Z") - scheduleLeadMinutes(id) * 60_000);
    assert.ok(scheduleLeadMinutes(id) < SCHEDULE_LEAD_WINDOW_MINUTES);
    assert.equal(await nextScheduledRun(env, { ...schedule, id }, next), next, "realigning keeps the same start");
    starts.push(next);
  }
  assert.ok(new Set(starts).size > 3, "monitors in one workspace start at different minutes before 8:00");
  const utc = { owner_email: "nozone@acme.dev", target_host: "acme.dev", client_emails_json: "[]" };
  assert.equal(await nextScheduledRun(env, utc, "2030-01-22T09:10:00Z"), "2030-01-22T09:10:00Z");
});

test("English is the fallback for unknown languages and missing translations", async () => {
  assert.equal(htmlLangAttributes("xx"), 'lang="en"');
  assert.equal(clientText("xx", "openReport"), "Open report");
  assert.equal(clientText("he", "openReport"), "Open report");

  const { portal } = portalWorld({ clientLanguage: "klingon" });
  const home = await portal("");
  assert.match(home, /<html lang="en"[ >]/);
  assert.ok(home.includes("Your SEO reports"));
  assert.match(await portal("", { cookie: "" }), /Email me a sign-in link/);

  const english = buildClientReportEmail({
    report: REPORT,
    branding: { agencyName: "Acme" },
    clientName: "Sam",
    shareUrl: "https://r.example/1",
    pdfUrl: "https://r.example/1.pdf",
    unsubscribeUrl: "https://r.example/u",
    language: "xx"
  });
  assert.equal(english.subject, "client.example SEO report: score 62");
  assert.match(english.text, /^Hi Sam,/);

  const recorded = new Set();
  buildWinBack({ appOrigin: ORIGIN, unsubscribeUrl: "u", t: (text) => (recorded.add(text), text) });
  recorded.add("For help, email {0}.");
  const dictionary = Object.fromEntries([...recorded].map((text) => [text, `DE ${text}`]));
  const german = await localizeEmail(
    (t) => buildWinBack({ appOrigin: ORIGIN, unsubscribeUrl: "u", t }),
    dictionary,
    "de"
  );
  assert.equal(german.language, "de");
  assert.ok(german.subject.startsWith("DE "));
  const partial = { ...dictionary };
  delete partial["Run a free audit"];
  const fallback = await localizeEmail(
    (t) => buildWinBack({ appOrigin: ORIGIN, unsubscribeUrl: "u", t }),
    partial,
    "de"
  );
  assert.equal(fallback.language, undefined);
  assert.equal(fallback.subject, "A month on: has anything changed on your site?");

  const db = createTestD1();
  const sent = [];
  const overlay = JSON.stringify(dictionary);
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) },
    REPORTS: { get: async (key) => (key === "ui-translations/de.json" ? { text: async () => overlay } : null) }
  };
  for (const [owner, language] of [
    ["deutsch@acme.dev", "de"],
    ["svenska@acme.dev", "sv"]
  ]) {
    db.insert("workspace_settings", { owner_email: owner, language, created_at: now(), updated_at: now() });
    db.insert("offer_entitlement_events", {
      id: `gone-${language}`,
      entitlement_id: "x",
      owner_email: owner,
      offer_key: "proof_monitoring",
      event: "subscription_inactive",
      from_status: "active",
      to_status: "cancelled",
      detail_json: "{}",
      created_at: new Date(Date.now() - 31 * DAY).toISOString()
    });
  }
  await sendLifecycleEmails(env);
  const winBack = (to) => sent.find((message) => message.to === to);
  assert.match(winBack("deutsch@acme.dev").html, /<html lang="de"/);
  assert.ok(winBack("deutsch@acme.dev").subject.startsWith("DE "));
  assert.match(winBack("svenska@acme.dev").html, /<html lang="en"/);
  assert.equal(winBack("svenska@acme.dev").subject, "A month on: has anything changed on your site?");
});

test("workspace language, time zone and date format save from account settings", async () => {
  const { call, db } = portalWorld();
  db.insert("audit_schedules", {
    id: "sched-1",
    owner_email: OWNER,
    owner_session_hash: "s",
    access_mode: "self-serve",
    target_url: "https://client.example/",
    target_host: "client.example",
    max_pages: 10,
    interval_days: 7,
    status: "active",
    next_run_at: "2030-01-22T15:00:00.000Z",
    created_at: now(),
    updated_at: now()
  });
  const empty = await (await call("GET", "/api/account/regional")).json();
  assert.equal(empty.saved, false);
  const saved = await (
    await call("POST", "/api/account/regional", { timeZone: "Asia/Kolkata", locale: "en-IN", language: "ar" })
  ).json();
  assert.deepEqual(
    { timeZone: saved.timeZone, locale: saved.locale, language: saved.language, saved: saved.saved },
    { timeZone: "Asia/Kolkata", locale: "en-IN", language: "ar", saved: true }
  );
  const row = await db.prepare(`SELECT next_run_at FROM audit_schedules WHERE id = 'sched-1'`).first();
  assert.equal(
    Date.parse(row.next_run_at),
    Date.parse("2030-01-23T02:30:00Z") - scheduleLeadMinutes("sched-1") * 60_000,
    "realigned to 8:00 Kolkata, started a few minutes early so the report lands on time"
  );
  assert.equal((await call("POST", "/api/account/regional", { timeZone: "Nowhere/Land" })).status, 400);
  assert.equal((await call("POST", "/api/account/regional", { language: "xx" })).status, 400);
});

test("portal fix labels and the expired-form page are translated in every client language", () => {
  const keys = [
    "fixApproval",
    "fixesWaiting",
    "fixesTitle",
    "fixApprove",
    "fixReject",
    "fixNote",
    "fixRejectSubmit",
    "fixNotice_approved",
    "fixNotice_rejected",
    "fixNotice_stale",
    "fixNotice_invalid",
    "fixNotice_limit",
    "pageExpired",
    "reloadReport"
  ];
  assert.equal(clientText("en", "pageExpired"), "This page expired");
  assert.equal(clientText("en", "reloadReport"), "Reload the report and try again.");
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    const translated = clientText(language, "backToReports") !== clientText("en", "backToReports");
    for (const key of keys) {
      const line = clientText(language, key);
      assert.ok(line && line !== key, `${language} ${key}`);
      if (translated && key !== "fixesTitle") assert.notEqual(line, clientText("en", key), `${language} ${key}`);
    }
  }
});

test("a German portal report has no English left in the score block, audit history or discussion", () => {
  const t = clientTranslator("de");
  const report = {
    ...REPORT,
    scannedAt: "2026-12-20T10:00:00Z",
    summary: { critical: 2, warnings: 3, notices: 0, pagesScanned: 8, maxPages: 50 },
    pageSummaries: [
      { url: "https://client.example/blog/a", critical: 1 },
      { url: "https://client.example/blog/b" },
      { url: "https://client.example/team", warnings: 1 }
    ],
    reportDelta: {
      status: "ready",
      summary: { scoreDelta: 5, fixedIssuesCount: 1, persistentIssuesCount: 2 },
      previous: { scannedAt: "2026-12-13T10:00:00Z" }
    }
  };
  const page = buildWhiteLabelReportHtml({
    report,
    locale: { language: "de", locale: "de", timeZone: "Europe/Berlin" },
    share: { clientName: "Client Co" },
    implementation: { rate: 64, audits: 5, from: "2026-08-01", to: "2026-11-20" },
    peerBenchmark: {
      label: "online stores",
      sites: 143,
      scorePercentile: 58,
      issuesPercentile: 61,
      medianScore: 60,
      windowDays: 90,
      day: "2026-12-05"
    }
  });
  const discussion = (comments) =>
    portalDiscussionHtml({
      comments,
      issues: [{ id: "f1", title: "Missing title" }],
      action: "/portal/x/reports/r/comments",
      csrf: "c",
      agencyName: "Northlight",
      escape: escapeHtml,
      t,
      formatDate: (value) => shortClientDate(value, t.language, { year: true })
    });
  const html = withPortalDiscussion(
    page,
    discussion([{ issueId: "f1", authorKind: "client", createdAt: "2026-12-21T10:00:00Z", body: "Geht das?" }])
  );
  const text = visibleText(html);
  for (const english of [
    "2 critical",
    "3 warnings",
    "pages checked",
    "allowed for this audit",
    "Source:",
    "Site crawl",
    "Saved audits",
    "Audit history",
    "Score improved",
    "Compared with",
    "Score change",
    "Still open",
    "Fixed",
    " since ",
    " vs ",
    "Discussion",
    "Questions and notes",
    "Comment",
    "Send to",
    "You ",
    "Dec 2026",
    "2026-12-21",
    "20.12.2026",
    "Pages by section",
    "Fix these first",
    "losing points",
    "Notices only",
    "No problems",
    " points",
    "The page has its own title",
    "Rerun the audit",
    "SEO issue",
    "Progress",
    "How the site is moving",
    "recommended fixes shipped",
    "Better than",
    "online stores",
    "Anonymised",
    "as of",
    "Prepared for your team"
  ]) {
    assert.ok(!text.includes(english), `German portal report still says "${english}"`);
  }
  assert.match(text, /2 kritisch · 3 Warnungen/);
  assert.match(text, /8 von maximal 50 Seiten geprüft/);
  assert.match(text, /\+5 seit 13\. Dez\./);
  assert.match(text, /Quelle: Website-Crawl · 20\. Dez\. 2026/);
  assert.match(text, /Audit-Verlauf Score um 5 gestiegen/);
  assert.match(text, /Quelle: Gespeicherte Audits · 13\. Dez\. 2026 vs\. 20\. Dez\. 2026/);
  assert.match(text, /Sie · 21\. Dez\. 2026 Geht das\?/);
  assert.match(text, /An Northlight senden/);
  assert.match(text, /Geprüft am 20\. Dez\. 2026/, "the footer uses the same short date as the score block");
  assert.match(text, /Seiten nach Bereich/);
  assert.match(text, /Zuerst beheben Missing title \+12 Punkte Missing structured data \+5 Punkte/);
  assert.match(text, /So prüfen Sie es Die Seite hat einen eigenen Titel/);
  assert.match(text, /Fortschritt Wie sich die Website entwickelt 64% der empfohlenen Korrekturen umgesetzt/);
  assert.match(text, /Besser als 58 % vergleichbarer Websites/);
  const empty = discussion([]);
  assert.match(empty, /Noch keine Kommentare\. Fragen Sie Northlight zu jedem Problem in diesem Bericht\./);
  const englishEmpty = portalDiscussionHtml({
    issues: [{ id: "f1", title: "x" }],
    agencyName: "Northlight",
    escape: escapeHtml
  });
  assert.match(englishEmpty, /No comments yet\. Ask Northlight about any problem in this report\./);
  assert.doesNotMatch(englishEmpty, /below/, "the problems sit above the discussion");
});

test("score block, audit history and discussion strings exist in every client language with a table", () => {
  const keys = [
    "pagesCheckedOf",
    "sinceDate",
    "sourceLine",
    "source_crawl",
    "source_audits",
    "historyEyebrow",
    "historyUp",
    "historyDown",
    "historySame",
    "historyCompared",
    "tileScoreChange",
    "tileStillOpen",
    "scoreNowAfter",
    "discussionEyebrow",
    "discussionTitle",
    "discussionEmpty",
    "discussionSend",
    "discussionYou",
    "reportIntro",
    "reportIntroDays"
  ];
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    const translated = clientText(language, "backToReports") !== clientText("en", "backToReports");
    for (const key of keys) {
      const line = clientText(language, key, { host: "h", days: 14, points: 5, agency: "A" });
      assert.ok(line && line !== key, `${language} ${key}`);
      if (translated && key !== "discussionEyebrow")
        assert.notEqual(
          line,
          clientText("en", key, { host: "h", days: 14, points: 5, agency: "A" }),
          `${language} ${key}`
        );
    }
  }
});

test("a German proposal, portal home and intake form leave no English in their own copy", () => {
  const locale = { language: "de", locale: "de", timeZone: "Europe/Berlin" };
  const visible = visibleText;
  const proposal = visible(
    proposalHtml({
      locale,
      branding: { agencyName: "Northlight" },
      proposal: {
        title: "Plan",
        host: "client.example",
        score: 71,
        projectedScore: 88,
        items: [{ title: "Missing title", severity: "critical", scoreGain: 8, area: "Search snippets" }],
        priceCents: 120000
      }
    })
  );
  const home = visible(
    portalHomeHtml({
      locale,
      base: "/portal/x",
      email: "a@client.example",
      clients: [
        {
          host: "client.example",
          name: "Client",
          implementation: { rate: 50, audits: 6, from: "2026-11-01", to: "2026-11-20" },
          reports: [
            { id: "r2", score: 70, createdAt: "2026-12-20T00:00:00Z", date: "2026-12-20" },
            { id: "r1", score: 66, createdAt: "2026-12-06T00:00:00Z", date: "2026-12-06" }
          ],
          proposals: []
        }
      ]
    })
  );
  const intake = visible(intakeHtml({ locale, branding: { agencyName: "Northlight" }, action: "/i/x" }));
  for (const [name, text] of Object.entries({ proposal, home, intake })) {
    for (const english of [
      "Prepared for your team",
      "Score now and after the work",
      "Latest score",
      "Score trend",
      " since ",
      "older audit",
      "Date",
      "Source:",
      "Site crawl",
      "latest ",
      "recommended fixes shipped",
      "audits,",
      "Search snippets"
    ]) {
      assert.ok(!text.includes(english), `German ${name} still says "${english}"`);
    }
  }
  assert.match(proposal, /Für Ihr Team erstellt\./);
  assert.match(proposal, /Missing title Such-Snippets · kritisch · \+8 Punkte/);
  const unknownArea = proposalHtml({
    locale,
    proposal: { title: "Plan", items: [{ title: "x", severity: "notice", area: "Widgets" }] }
  });
  assert.match(visible(unknownArea), /x Widgets · /, "an area without a label falls back to its name");
  assert.match(home, /Aktueller Score/);
  assert.match(home, /Quelle: Website-Crawl · zuletzt 2026-12-20/);
  assert.match(home, /Der Fortschritt enthält 4 ältere Audits, deren Berichte abgelaufen sind\./);
  assert.match(home, /6 Audits, 1\.–20\. Nov\. 2026/);
  assert.match(intake, /Für Ihr Team erstellt\./);
});

test("German dead links, password errors, withdrawn proposals, gone forms and unavailable fixes leave no English", async () => {
  const { db, env, call, portalToken } = portalWorld({ clientLanguage: "de" });
  const fetchText = async (path, init = {}) => {
    const response = await app.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
    return { status: response.status, text: visibleText(await response.text()) };
  };
  const created = await call("POST", "/api/reports/client-report-0001/share", { password: "correct horse battery" });
  assert.equal(created.status, 200, await created.clone().text());
  const shareId = (await created.json()).share.id;
  const ask = "Bitten Sie den Absender um einen neuen Link.";
  const english = ["Ask the sender", "for a new link", "Password did not match", "not available", "Ask your agency"];
  const noEnglish = (name, text) => {
    for (const line of english) assert.ok(!text.includes(line), `German ${name} still says "${line}"`);
  };

  const wrong = await fetchText(`/r/${shareId}/unlock`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "password=wrong-password-123"
  });
  assert.equal(wrong.status, 401);
  assert.ok(wrong.text.includes(clientText("de", "passwordMismatch")), wrong.text);
  noEnglish("password form", wrong.text);

  env.SEOFIXKIT_TEASER_REPORTS = "true";
  db.sqlite
    .prepare("UPDATE offer_entitlements SET status = 'cancelled', revoked_at = ?")
    .run(new Date(Date.now() - 60 * DAY).toISOString());
  const paused = await fetchText(`/r/${shareId}`);
  assert.equal(paused.status, 403);
  assert.ok(paused.text.includes(`Die Freigabe dieses Berichts ist pausiert. ${ask}`), paused.text);
  noEnglish("paused link", paused.text);
  delete env.SEOFIXKIT_TEASER_REPORTS;
  db.sqlite.prepare("UPDATE offer_entitlements SET status = 'active', revoked_at = NULL").run();

  db.sqlite.prepare("UPDATE audit_reports SET expires_at = ?").run(new Date(Date.now() - 1000).toISOString());
  const deleted = await fetchText(`/r/${shareId}`);
  assert.equal(deleted.status, 404);
  assert.ok(deleted.text.includes(`Dieser Bericht existiert nicht mehr. ${ask}`), deleted.text);
  noEnglish("deleted report", deleted.text);

  db.sqlite.prepare("UPDATE report_share_links SET status = 'revoked'").run();
  const gone = await fetchText(`/r/${shareId}`);
  assert.equal(gone.status, 404);
  assert.ok(gone.text.includes(`Dieser Berichtslink wurde nicht gefunden oder ist abgelaufen. ${ask}`), gone.text);
  noEnglish("dead link", gone.text);
  const unknown = await fetchText("/r/00000000-0000-4000-8000-000000000000");
  assert.ok(unknown.text.includes("This report link was not found or has expired. Ask the sender for a new link."));

  const csrf = await hmacSha256Hex(portalToken, "portal-csrf");
  const fix = await fetchText(`/portal/${PORTAL_ID}/reports/client-report-0001/fixes`, {
    method: "POST",
    headers: { cookie: `sfk_portal=${portalToken}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrf, decision: "approve", action_id: "missing-action" })
  });
  assert.equal(fix.status, 404);
  assert.ok(fix.text.includes(clientText("de", "fixUnavailable")), fix.text);
  assert.ok(fix.text.includes(clientText("de", "askUpdate")));
  noEnglish("portal fix page", fix.text);

  const proposalId = "a".repeat(24);
  db.insert("agency_proposals", {
    id: proposalId,
    owner_email: OWNER,
    report_id: "client-report-0001",
    host: "client.example",
    title: "Plan",
    items_json: "[]",
    revoked_at: now(),
    created_at: now(),
    updated_at: now()
  });
  const withdrawn = await fetchText(`/p/${proposalId}`);
  assert.equal(withdrawn.status, 404);
  assert.ok(withdrawn.text.includes(clientText("de", "proposalNotFound")), withdrawn.text);
  assert.ok(withdrawn.text.includes(clientText("de", "proposalGone")));
  noEnglish("withdrawn proposal", withdrawn.text);
  assert.ok((await fetchText(`/p/${"b".repeat(24)}`)).text.includes("This proposal isn’t available"));
  const germanBrowser = { headers: { "accept-language": "de-DE,de;q=0.9,en;q=0.5" } };
  const unknownGerman = await fetchText(`/p/${"b".repeat(24)}`, germanBrowser);
  assert.ok(unknownGerman.text.includes(clientText("de", "proposalNotFound")), unknownGerman.text);
  const noPortal = await fetchText("/portal/unknown-portal", germanBrowser);
  assert.equal(noPortal.status, 404);
  assert.ok(noPortal.text.includes(clientText("de", "portalNotFound")), noPortal.text);
  assert.ok(noPortal.text.includes(clientText("de", "askPortalLink")));
  assert.ok((await fetchText("/portal/unknown-portal")).text.includes("Portal not found"));

  const intakeId = "c".repeat(24);
  db.insert("agency_intake_links", {
    id: intakeId,
    owner_email: OWNER,
    host: "client.example",
    created_at: now(),
    revoked_at: now()
  });
  const form = await fetchText(`/intake/${intakeId}`);
  assert.equal(form.status, 404);
  assert.ok(form.text.includes(clientText("de", "formNotFound")), form.text);
  assert.ok(form.text.includes(clientText("de", "formGone")));
  noEnglish("gone intake form", form.text);
  assert.ok((await fetchText(`/intake/${"d".repeat(24)}`)).text.includes("Form not found"));
});

test("dead-link, password and area strings exist in every client language with a table", () => {
  const areas = ["Paid ads", "Security", "Content quality", "Google listings", "AI crawler access", "AI answers"];
  const more = ["Indexing", "Speed", "Search snippets", "Page structure", "Links", "Structured data", "Other"];
  const keys = [
    "theSender",
    "sharePaused",
    "linkGone",
    "reportGone",
    "passwordMismatch",
    "fixUnavailable",
    ...[...areas, ...more].map((area) => `area_${area}`)
  ];
  for (const language of Object.keys(CLIENT_LANGUAGES)) {
    const translated = clientText(language, "backToReports") !== clientText("en", "backToReports");
    for (const key of keys) {
      const line = clientText(language, key, { agency: "Northlight" });
      assert.ok(line && line !== key, `${language} ${key}`);
      if (/^(share|link|report)/.test(key)) assert.ok(line.includes("Northlight"), `${language} ${key}`);
      if (translated && !/^area_(Links|Other)$/.test(key))
        assert.notEqual(line, clientText("en", key, { agency: "Northlight" }), `${language} ${key}`);
    }
  }
});
