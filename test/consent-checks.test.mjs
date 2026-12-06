import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { auditUrl } from "../server/audit/engine.js";
import {
  ACCEPT_WORDS,
  REJECT_WORDS,
  classifyButton,
  consentFindings,
  gpcFileStatus,
  refusalParity,
  vendorForRequest,
  vendorForStorageKey
} from "../shared/consent-audit.js";

test("banner buttons are read in all 16 languages, and refusal wins over accept and settings", () => {
  assert.equal(Object.keys(ACCEPT_WORDS).length, 16);
  assert.deepEqual(Object.keys(REJECT_WORDS), Object.keys(ACCEPT_WORDS));
  for (const [language, words] of Object.entries(REJECT_WORDS)) {
    assert.equal(classifyButton(words[0]), "reject", `${language}: ${words[0]}`);
    assert.equal(classifyButton(ACCEPT_WORDS[language][0]), "accept", `${language}: ${ACCEPT_WORDS[language][0]}`);
  }
  assert.equal(classifyButton("Nur notwendige akzeptieren"), "reject");
  assert.equal(classifyButton("Accept only necessary"), "reject");
  assert.equal(classifyButton("同意しない"), "reject");
  assert.equal(classifyButton("Cookie settings"), "settings");
  assert.equal(classifyButton("OK"), "accept");
  assert.equal(classifyButton("Booking"), "");
  assert.equal(classifyButton("Read our full cookie policy to learn how we accept and store your data"), "");
});

test("tracker requests are named by vendor, first-party and consent-denied Google pings are not", () => {
  const page = "https://shop.example/";
  assert.equal(vendorForRequest("https://connect.facebook.net/en_US/fbevents.js", page).name, "Meta Pixel");
  assert.equal(vendorForRequest("https://www.facebook.com/tr/?id=1&ev=PageView", page).name, "Meta Pixel");
  assert.equal(vendorForRequest("https://www.facebook.com/plugins/like.php", page), null);
  assert.equal(vendorForRequest("https://region1.google-analytics.com/g/collect?v=2&gcs=G100", page), null);
  assert.equal(
    vendorForRequest("https://region1.google-analytics.com/g/collect?v=2&gcs=G111", page).name,
    "Google Analytics"
  );
  assert.equal(vendorForRequest("https://script.hotjar.com/modules.js", page).category, "replay");
  assert.equal(vendorForRequest("https://cdn.shop.example/app.js", page), null);
  assert.equal(vendorForStorageKey("_ga_ABC123").name, "Google Analytics");
  assert.equal(vendorForStorageKey("_hjSessionUser_1").name, "Hotjar");
  assert.equal(vendorForStorageKey("session"), null);
  assert.deepEqual(gpcFileStatus({ ok: true, body: '{"gpc": true, "lastUpdate": "2026-01-01"}' }), {
    found: true,
    gpc: true,
    lastUpdate: "2026-01-01"
  });
  assert.deepEqual(gpcFileStatus({ ok: true, body: "<!doctype html>" }), { found: false });
});

test("refusal parity flags a missing, smaller, plain-text or faint reject button", () => {
  const button = (kind, text, extra = {}) => ({
    kind,
    text,
    width: 160,
    height: 44,
    fillContrast: 4,
    textContrast: 7,
    outlined: false,
    ...extra
  });
  assert.equal(refusalParity({ found: true, buttons: [button("accept", "Accept all")] }).status, "missing");
  assert.equal(
    refusalParity({ found: true, buttons: [button("accept", "Accept all"), button("reject", "Reject all")] }).status,
    "equal"
  );
  const demoted = refusalParity({
    found: true,
    buttons: [
      button("accept", "Accept all"),
      button("reject", "Reject", { width: 60, height: 20, fillContrast: 1, textContrast: 2.1 })
    ]
  });
  assert.equal(demoted.status, "demoted");
  assert.equal(demoted.problems.length, 3);
  assert.equal(refusalParity({ found: false, buttons: [] }), null);
});

test("findings name the vendors and stay quiet when nothing tracks", () => {
  const base = {
    url: "https://shop.example/",
    banner: { found: true, buttons: [] },
    parity: null,
    beforeChoice: [],
    rejected: true,
    afterReject: [],
    optOutLink: "",
    gpc: { status: "no-ads", adsWith: [], adsWithout: [], confirmation: "", wellKnown: null },
    publisherAds: false,
    tcf: { present: false }
  };
  assert.deepEqual(consentFindings(base), []);
  assert.deepEqual(consentFindings(null), []);
  const chatOnly = consentFindings({
    ...base,
    beforeChoice: [{ name: "Intercom", category: "chat", hosts: ["widget.intercom.io"], cookies: [] }]
  });
  assert.equal(chatOnly[0].severity, "notice");
  const noBanner = consentFindings({
    ...base,
    banner: { found: false, buttons: [] },
    beforeChoice: [{ name: "Hotjar", category: "replay", hosts: ["script.hotjar.com"], cookies: ["_hjid"] }]
  });
  assert.equal(noBanner[0].title, "Trackers run and no cookie banner was shown");
  assert.match(noBanner[0].evidence, /Hotjar \(session replay: script\.hotjar\.com, cookie _hjid\)/);
});

function consentSite() {
  const banner = (
    buttons
  ) => `<div id="cookie-banner" style="position:fixed;bottom:0;left:0;right:0;background:#fff;padding:16px">
    <p>We use cookies to measure and personalise ads.</p>${buttons}</div>`;
  const pages = {
    "/": `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop | Acme</title>
      <script>document.cookie = "_fbp=fb.1.1; path=/";
        if (!navigator.globalPrivacyControl) document.cookie = "_gcl_au=1.1; path=/";</script></head>
      <body><main><h1>Shop</h1><p>${"Acme sells sturdy widgets. ".repeat(40)}</p>
      <ins class="adsbygoogle" style="display:block"></ins></main>
      ${banner(`<button id="yes" style="background:#0a58ca;color:#fff;border:0;padding:14px 48px;font-size:18px">Accept all</button>
        <a href="#" id="no" style="color:#bbb;font-size:11px" onclick="document.cookie='_hjSession_1=1; path=/';document.getElementById('cookie-banner').remove();return false">Reject all</a>`)}
      </body></html>`,
    "/honored": `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>News | Acme</title>
      <script>window.__tcfapi = (command, version, callback) => callback({ cmpId: 300, cmpLoaded: true, tcfPolicyVersion: 2 }, true);
        if (!navigator.globalPrivacyControl) document.cookie = "_fbp=fb.1.2; path=/";</script></head>
      <body><main><h1>News</h1><p>${"Acme covers widget news every day. ".repeat(40)}</p>
      <script async src="/pagead/js/adsbygoogle.js"></script></main>
      <footer><a href="/choices">Your Privacy Choices</a></footer>
      ${banner(`<button style="background:#111;color:#fff;border:0;padding:12px 32px">Accept all</button>
        <button style="background:#eee;color:#111;border:0;padding:12px 32px">Cookie settings</button>`)}
      </body></html>`
  };
  return http.createServer((request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const html = pages[path];
    response.writeHead(html ? 200 : 404, { "content-type": html ? "text/html" : "text/plain" });
    response.end(html || "Not found");
  });
}

test("a real rendered audit records tracking before consent and after refusal, GPC and the missing CMP", async () => {
  const server = consentSite();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const options = { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 };
    const report = await auditUrl(`${origin}/`, options);
    const byTitle = (title) => report.findings.find((item) => item.title === title);

    assert.equal(report.consent.banner.found, true);
    const before = byTitle("Trackers load before the visitor answers the cookie banner");
    assert.ok(before, "tracking before consent is flagged");
    assert.match(before.evidence, /Meta Pixel \(ad pixel: cookie _fbp\)/);
    assert.match(before.evidence, /Google Ads \(ad pixel: cookie _gcl_au\)/);

    const after = byTitle("Trackers still run after the visitor clicks Reject all");
    assert.equal(after?.severity, "critical");
    assert.match(after.evidence, /After clicking "Reject all".*Hotjar \(session replay: cookie _hjSession_1\)/);

    const parity = byTitle("Reject button is less prominent than Accept on the cookie banner");
    assert.ok(parity, "the faint text-link reject is flagged");
    assert.match(parity.evidence, /plain text/);

    const gpc = byTitle("Ad trackers ignore Global Privacy Control");
    assert.match(gpc.evidence, /Meta Pixel still loaded.*There is no \/\.well-known\/gpc\.json file\./);
    assert.ok(!gpc.evidence.includes("Google Ads"), "the tag that respects GPC is not blamed");
    assert.ok(byTitle("No Do Not Sell or Share link for US visitors"));
    assert.ok(byTitle("Publisher ads run without a certified consent tool"));

    const honored = await auditUrl(`${origin}/honored`, options);
    const titles = honored.findings.map((item) => item.title);
    assert.ok(titles.includes("Cookie banner has no Reject all button on its first screen"));
    assert.ok(titles.includes("No confirmation shown when Global Privacy Control is honored"));
    assert.ok(!titles.includes("No Do Not Sell or Share link for US visitors"), "the footer link is found");
    assert.equal(honored.consent.tcf.tcfPolicyVersion, 2);
    assert.ok(titles.includes("Consent tool uses an outdated TCF version"));
  } finally {
    server.close();
  }
});
