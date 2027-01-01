import assert from "node:assert/strict";
import test from "node:test";
import { copyrightYear, regionFacts, regionFindings } from "../shared/region-rules.js";
import { experienceFindings, pdfFacts, pdfProbeLimit, pdfTitleIsFileName } from "../shared/site-signal-rules.js";

const NOW = "2026-12-05T12:00:00Z";
const page = (url, html, text, extra = {}) => ({
  url,
  finalUrl: url,
  status: 200,
  isHtml: true,
  ...extra,
  static: { ...(extra.static || {}), hygiene: { region: regionFacts(html, text) } }
});

test("China-facing pages that load Google services are flagged", () => {
  const google =
    '<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"><script src="https://www.google.com/recaptcha/api.js"></script><iframe src="https://www.youtube.com/embed/abc"></iframe>';
  assert.deepEqual(regionFacts(google, "").chinaBlocked, ["Google Fonts", "Google reCAPTCHA", "YouTube embeds"]);
  assert.deepEqual(
    regionFacts('<script src="https://www.recaptcha.net/recaptcha/api.js"></script>', "").chinaBlocked,
    []
  );
  const zh = page("https://a.com/zh/", google, "", { static: { lang: "zh-CN" } });
  const alt = page("https://a.com/cn/about", google, "");
  const en = page("https://a.com/", google, "", {
    static: { lang: "en", hreflangs: [{ hreflang: "zh-Hans", href: "https://a.com/cn/about" }] }
  });
  const tw = page("https://a.com/tw/", google, "", { static: { lang: "zh-TW" } });
  const [finding] = regionFindings({ pages: [zh, alt, en, tw], now: NOW });
  assert.equal(finding.title, "Pages for China load Google services that are blocked there");
  assert.match(finding.evidence, /\/zh\/.*\/cn\/about/);
  assert.doesNotMatch(finding.evidence, /\/tw\//);
  assert.deepEqual(regionFindings({ pages: [tw], now: NOW }), []);
});

test("an out-of-date copyright year is a notice", () => {
  assert.equal(copyrightYear("© 2019–2024 Acme Inc. All rights reserved"), 2024);
  assert.equal(copyrightYear("Copyright 2026 Acme"), 2026);
  assert.equal(copyrightYear("Founded in 2001"), null);
  const old = page("https://a.com/", "", "Home … © 2023 Acme");
  const fresh = page("https://a.com/x", "", "© 2026 Acme");
  const [finding] = regionFindings({ pages: [old, fresh], now: NOW });
  assert.equal(finding.severity, "notice");
  assert.match(finding.evidence, /^1 page shows © 2023 instead of 2026/);
  assert.deepEqual(
    regionFindings({ pages: [page("https://a.com/", "", "© 2026 Acme")], now: "2027-01-10T00:00:00Z" }),
    []
  );
});

test("PDF checks read more files, and flag missing language and file-name titles", () => {
  assert.equal(pdfProbeLimit(10), 5);
  assert.equal(pdfProbeLimit(200), 20);
  assert.equal(pdfProbeLimit(5000), 40);
  assert.equal(pdfTitleIsFileName("annual_report_final_v3", "https://a.com/files/annual_report_final_v3.pdf"), true);
  assert.equal(pdfTitleIsFileName("Microsoft Word - brochure.docx", "https://a.com/b.pdf"), true);
  assert.equal(pdfTitleIsFileName("Annual report 2026", "https://a.com/files/annual-report-2026.pdf"), false);
  const body = "%PDF-1.7 /Title (brochure_v2.docx) /MarkInfo << /Marked true >> /StructTreeRoot 3 0 R";
  const facts = pdfFacts(body, body.length);
  assert.equal(facts.lang, "");
  assert.equal(pdfFacts(`${body} /Lang (en-GB)`, body.length + 14).lang, "en-GB");
  const findings = experienceFindings({
    pages: [],
    probes: { pdfs: [{ url: "https://a.com/brochure_v2.pdf", status: 200, bytes: 1000, ...facts }] }
  });
  const pdf = findings.find((item) => item.title === "Linked PDFs need attention");
  assert.match(pdf.evidence, /title is just the file name/);
  assert.match(pdf.evidence, /no document language/);
  assert.doesNotMatch(pdf.evidence, /not tagged/);
});
