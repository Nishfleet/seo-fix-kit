import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { emailBreakDomains, emailHeading, emailLayout, emailLookColors, emailPlain } from "../shared/email-layout.js";
import { accessLinkMessage } from "../worker/lib/account-emails.js";
import { buildClientReportEmail, clientReportFailedMessage } from "../worker/lib/client-reports.js";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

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

test("the old look renders the sign-in email exactly as before", () => {
  const message = signIn("old");
  const html = emailLayout({ preheader: message.preheader, body: message.html, look: "old" });
  assert.equal(
    createHash("sha256").update(html).digest("hex"),
    "b1a83ef02f6664d7587f893377ef3bfb97b17d380e866aed836c71146055deb9"
  );
  assert.match(
    message.html,
    /Or paste this link into your browser: <a href="[^"]+" class="sfk-link" style="color:#0f7a56;text-decoration:underline">/,
    "the paste-this-link URL is an underlined link colour, not muted grey"
  );
  assert.match(
    html,
    /\.sfk-muted a\.sfk-link\{color:#98f0cc!important\}/,
    "and stays a light link colour in dark mode"
  );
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
  assert.notEqual(html, emailLayout({ preheader: message.preheader, body: signIn("old").html, look: "old" }));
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
});

test(
  "an agency email in the old look carries the agency colour, a styled PDF link and a footnote @old-look",
  { skip: NEW_LOOK_ON },
  () => {
    const { html } = clientReport("old");
    assert.match(html, /class="sfk-btnb" align="center" bgcolor="#5b3cc4"/);
    assert.match(html, /class="sfk-btnb-a"[^>]*color:#ffffff/);
    assert.doesNotMatch(html, /#0f7a56|class="sfk-btn-a"/);
    assert.match(
      html,
      /your browser: <a href="[^"]+" class="sfk-ink" style="color:#5b3cc4;text-decoration:underline">/
    );
    assert.match(emailLayout({ body: html, look: "old" }), /\.sfk-muted a\.sfk-ink\{color:#f2f1ea!important\}/);
    assert.match(
      html,
      /<a class="sfk-ink" href="[^"]*5e1c\.pdf" style="color:#5b3cc4;font-weight:600;text-decoration:underline">/
    );
    assert.match(
      html,
      /<p class="sfk-muted sfk-rule"[^>]*>Sent by Northlight Digital\.[^<]*<a [^>]*class="sfk-muted"[^>]*underline">Stop/
    );
    const pale = buildClientReportEmail({
      report: { id: "rep_1", url: "https://a.example/", score: 84, findings: [] },
      branding: { ...branding, brandColor: "#f5c518" },
      clientName: "Amara",
      shareUrl: "https://a.example/r",
      pdfUrl: "https://a.example/r.pdf",
      unsubscribeUrl: "https://a.example/u",
      look: "old"
    }).html;
    assert.match(pale, /class="sfk-btn" align="center" bgcolor="#0f7a56"/, "a pale colour falls back to the default");
    assert.doesNotMatch(pale, /#f5c518/);
  }
);

test("the client report email opens with a heading and its score in both looks", () => {
  const moved = (look) =>
    buildClientReportEmail({
      report: {
        id: "rep_1",
        url: "https://brightsmilefamilydental.example/",
        score: 84,
        findings: [],
        reportDelta: { status: "ready", summary: { scoreDelta: 6, fixedIssuesCount: 2 } }
      },
      branding,
      clientName: "Amara",
      shareUrl: "https://reports.northlight.example/r/5e1c",
      pdfUrl: "https://reports.northlight.example/r/5e1c.pdf",
      unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/tok",
      look
    }).html;
  for (const html of [moved(""), moved("new")]) {
    assert.match(
      html,
      /^<p [^>]*font-size:22px[^>]*>Your SEO report for (<span[^>]*>)?brightsmilefamilydental\.example(<\/span>)?<\/p>/
    );
    assert.match(html, /<\/p><table[^>]*>.*?>SEO score<\/td><td[^>]*>84\/100 \(up 6\)<\/td>.*?<\/table><p /);
  }
  assert.match(clientReport().html, />SEO score<\/td><td[^>]*>84\/100<\/td>/);
});

test("a pale agency colour gets dark button text so the label stays readable", () => {
  assert.equal(emailLookColors("#f5c518").buttonText, "#1a2b42");
  assert.equal(emailLookColors("#5b3cc4").buttonText, "#ffffff");
  assert.equal(emailLookColors("").button, "#00704a");
});

test("both email looks head with the green app tile, the same mark as the app and the favicon", () => {
  const html = emailLayout({ body: "<p>hi</p>", look: "new" });
  assert.match(html, /<img src="[^"]*\/brand\/app-icon-48\.png" width="24" height="24" alt=""/);
  assert.doesNotMatch(html, /sfk-mark/);
  assert.match(emailLayout({ body: "<p>hi</p>" }), /app-icon-48\.png/);
});

test(
  "displayed domains stay whole, while long links break only at their dots and slashes @old-look",
  { skip: NEW_LOOK_ON },
  () => {
    const whole = (domain) => `<span style="white-space:nowrap">${domain}</span>`;
    assert.equal(emailBreakDomains("brightsmile.example"), "brightsmile.<wbr>example");
    assert.equal(emailPlain("Report for <a.example>"), `Report for &lt;${whole("a.example")}&gt;`);
    assert.equal(emailPlain("Score 4.5 for Dr. Okafor"), "Score 4.5 for Dr. Okafor");
    assert.equal(emailPlain("See https://a.example/x and b@c.example"), "See https://a.example/x and b@c.example");
    const heading = emailHeading("Your report for brightsmilefamilydental.example is ready", { look: "new" });
    assert.match(heading, new RegExp(whole("brightsmilefamilydental\\.example")));
    assert.match(heading, /word-break:normal;overflow-wrap:break-word;-webkit-hyphens:none;hyphens:none/);
    assert.doesNotMatch(heading, /break-word"|word-break:break-word/);
    assert.doesNotMatch(emailHeading("a.example"), /<wbr>/);
    assert.match(clientReport("new").html, new RegExp(whole("brightsmilefamilydental\\.example")));
    const unreachable = buildClientReportEmail({
      report: { id: "rep_1", url: "https://brightsmilefamilydental.example/", servedError: { title: "Parked" } },
      branding,
      clientName: "Amara",
      shareUrl: "https://reports.northlight.example/r/5e1c",
      pdfUrl: "https://reports.northlight.example/r/5e1c.pdf",
      unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/tok"
    });
    assert.match(unreachable.html, new RegExp(whole("brightsmilefamilydental\\.example")));
    assert.match(clientReport("new").html, />https:\/\/reports\.<wbr>northlight\.<wbr>example\/<wbr>r\/<wbr>5e1c<\/a>/);
    assert.doesNotMatch(clientReport("new").html, /break-all/);
    assert.doesNotMatch(clientReport("old").html, /\.<wbr>|break-all/);
    assert.match(clientReport("old").html, />https:\/\/reports\.northlight\.example\/<wbr>r\/<wbr>5e1c<\/a>/);
  }
);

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
