import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { emailBreakDomains, emailHeading, emailLayout, emailLookColors, emailPlain } from "../shared/email-layout.js";
import { accessLinkMessage } from "../worker/lib/account-emails.js";
import { buildClientReportEmail, clientReportFailedMessage } from "../worker/lib/client-reports.js";

const signIn = (look) =>
  accessLinkMessage({
    ownerEmail: "dana@northlight.example",
    accessUrl: "https://seofixkit.com/access/verify/9f3c1a7e2b6d4e80",
    code: "482913",
    expiresMinutes: 15,
    ...(look ? { look } : {})
  });

const branding = {
  agencyName: "Northlight Digital",
  logoUrl: "https://northlight.example/logo.png",
  brandColor: "#5b3cc4",
  accentColor: "#d9488f"
};

const clientReport = (look) =>
  buildClientReportEmail({
    report: { id: "rep_1", url: "https://brightsmilefamilydental.example/", score: 84, findings: [] },
    branding,
    clientName: "Amara",
    shareUrl: "https://reports.northlight.example/r/5e1c",
    pdfUrl: "https://reports.northlight.example/r/5e1c.pdf",
    unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/tok",
    ...(look ? { look } : {})
  });

test("the default look renders the sign-in email exactly as before", () => {
  const message = signIn();
  const html = emailLayout({ preheader: message.preheader, body: message.html });
  assert.equal(
    createHash("sha256").update(html).digest("hex"),
    "1b43e38cba8589167392f639ca9e0a6082029c2c4f1b79eebf45ec5a5e096517"
  );
  assert.equal(signIn("old").html, message.html);
  assert.equal(emailLayout({ preheader: message.preheader, body: message.html, look: "old" }), html);
});

test("the new look declares light and dark schemes and carries a dark media query", () => {
  const message = signIn("new");
  const html = emailLayout({ preheader: message.preheader, body: message.html, look: "new" });
  assert.match(html, /<meta name="color-scheme" content="light dark" \/>/);
  assert.match(html, /<meta name="supported-color-schemes" content="light dark" \/>/);
  assert.match(html, /@media \(prefers-color-scheme:dark\)\{\.sfk-page\{background:#0d1420!important\}/);
  assert.match(html, /\[data-ogsc\] \.sfk-btn-a\{color:#ffffff!important\}/);
  assert.match(html, /max-width:560px/);
  assert.match(html, /border:1px solid #dbe2eb;border-radius:8px/);
  assert.notEqual(html, emailLayout({ preheader: message.preheader, body: signIn().html }));
});

test("an agency email in the new look puts the agency colour on its button and links", () => {
  const message = clientReport("new");
  assert.match(message.html, /class="sfk-btn" align="center" bgcolor="#5b3cc4" style="background:#5b3cc4/);
  assert.match(
    message.html,
    /class="sfk-link" href="https:\/\/reports\.northlight\.example\/r\/5e1c\.pdf" style="color:#5b3cc4/
  );
  assert.doesNotMatch(message.html, /#00704a|#0f7a56/);
  const html = emailLayout({
    body: message.html,
    brand: { name: "Northlight Digital", color: "#5b3cc4", logoUrl: branding.logoUrl },
    look: "new"
  });
  assert.match(html, /class="sfk-logo"/);
  assert.match(html, new RegExp(`\\.sfk-link\\{color:${emailLookColors("#5b3cc4").darkLink}!important`));
  assert.doesNotMatch(clientReport().html, /#5b3cc4/);
});

test("a pale agency colour gets dark button text so the label stays readable", () => {
  assert.equal(emailLookColors("#f5c518").buttonText, "#1a2b42");
  assert.equal(emailLookColors("#5b3cc4").buttonText, "#ffffff");
  assert.equal(emailLookColors("").button, "#00704a");
});

test("the new-look header draws the app's navy grid mark instead of the green app icon", () => {
  const html = emailLayout({ body: "<p>hi</p>", look: "new" });
  assert.doesNotMatch(html, /app-icon-48\.png/);
  assert.equal(html.match(/class="sfk-mark" width="6" height="6" bgcolor="#1a2b42"/g)?.length, 8);
  assert.equal(html.match(/width="6" height="6" bgcolor="#00915e"/g)?.length, 1);
  assert.match(html, /\.sfk-mark\{background:#e8edf4!important\}/);
  assert.match(emailLayout({ body: "<p>hi</p>" }), /app-icon-48\.png/);
});

test("displayed domains break only at their dots and never mid-word", () => {
  assert.equal(emailBreakDomains("brightsmile.example"), "brightsmile.<wbr>example");
  assert.equal(emailPlain("Report for <a.example>"), "Report for &lt;a.<wbr>example&gt;");
  assert.equal(emailPlain("Score 4.5 for Dr. Okafor"), "Score 4.5 for Dr. Okafor");
  const heading = emailHeading("Your report for brightsmilefamilydental.example is ready", { look: "new" });
  assert.match(heading, /brightsmilefamilydental\.<wbr>example/);
  assert.match(heading, /word-break:normal;overflow-wrap:break-word;-webkit-hyphens:none;hyphens:none/);
  assert.doesNotMatch(heading, /break-word"|word-break:break-word/);
  assert.doesNotMatch(emailHeading("a.example"), /<wbr>/);
  assert.match(clientReport("new").html, /brightsmilefamilydental\.<wbr>example/);
  assert.match(clientReport("new").html, />https:\/\/reports\.<wbr>northlight\.<wbr>example\/<wbr>r\/<wbr>5e1c<\/a>/);
  assert.doesNotMatch(clientReport("new").html, /break-all/);
  assert.doesNotMatch(clientReport().html, /\.<wbr>|break-all/);
  assert.match(clientReport().html, />https:\/\/reports\.northlight\.example\/<wbr>r\/<wbr>5e1c<\/a>/);
});

test("report emails use the app's words: Clients page, problems, and plain AI share", () => {
  const failed = clientReportFailedMessage({
    clientName: "Bright Smile",
    host: "brightsmile.example",
    failed: ["desk@brightsmile.example"],
    shareUrl: "https://seofixkit.com/r/abc",
    appOrigin: "https://seofixkit.com",
    look: "new"
  });
  assert.match(failed.text, /check the address on the Clients page/);
  assert.doesNotMatch(failed.html, /Agency page/);
  const report = buildClientReportEmail({
    report: {
      id: "rep_1",
      url: "https://brightsmile.example/",
      score: 80,
      findings: [{ severity: "warning" }, { severity: "critical" }]
    },
    branding,
    clientName: "Amara",
    shareUrl: "https://x/r/1",
    pdfUrl: "https://x/r/1.pdf",
    unsubscribeUrl: "https://x/u",
    aiVisibility: { mentionRate: 42, citationRate: 18, share: 27 },
    look: "new"
  });
  assert.match(report.text, /2 problems still open/);
  assert.match(
    report.text,
    /AI answers: you’re named in 42% and your site is linked in 18%\. Of all mentions of you and your competitors, 27% are you\./
  );
  assert.doesNotMatch(report.text, /items still open|share of voice/);
});
