import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { emailLayout, emailLookColors } from "../shared/email-layout.js";
import { accessLinkMessage } from "../worker/lib/account-emails.js";
import { buildClientReportEmail } from "../worker/lib/client-reports.js";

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
    "c8ea68075b22057a52aef8d135cc66139b4127c2500166c6cd38137890e9f71e"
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
