import assert from "node:assert/strict";
import test from "node:test";
import { emailObfuscationFindings, emailProtectionFacts, isEmailProtectionUrl } from "../shared/cloudflare-rules.js";
import { htmlHygiene } from "../shared/hygiene-rules.js";

const CF_PAGE = `<p>Email <a href="/cdn-cgi/l/email-protection#7f1c10110b1e1c0b3f1e1c1012511c1012"><span class="__cf_email__" data-cfemail="7f1c10110b1e1c0b3f1e1c1012511c1012">[email&#160;protected]</span></a></p>`;
const page = (url, html) => ({
  url,
  finalUrl: url,
  status: 200,
  isHtml: true,
  static: { hygiene: { emailProtection: emailProtectionFacts(html) } }
});

test("Cloudflare email obfuscation is spotted from the raw HTML", () => {
  assert.deepEqual(emailProtectionFacts(CF_PAGE), { links: 1, hidden: 2 });
  assert.deepEqual(emailProtectionFacts('<a href="mailto:hi@acme.com">hi@acme.com</a>'), { links: 0, hidden: 0 });
  assert.equal(isEmailProtectionUrl("https://acme.com/cdn-cgi/l/email-protection#7f1c"), true);
  assert.equal(isEmailProtectionUrl("https://acme.com/cdn-cgi/image/width=200/a.png"), false);
});

test("one notice lists the pages that hide addresses; clean sites get none", () => {
  const [finding] = emailObfuscationFindings({
    pages: [page("https://acme.com/contact", CF_PAGE), page("https://acme.com/", "<p>Hello</p>")]
  });
  assert.equal(finding.severity, "notice");
  assert.match(finding.evidence, /1 page with hidden addresses and 1 email-protection link: \/contact\./);
  assert.match(finding.fix, /Email Address Obfuscation/);
  assert.deepEqual(emailObfuscationFindings({ pages: [page("https://acme.com/", "<p>Hi</p>")] }), []);
});

test("the hygiene facts carry the email protection counts", () => {
  const facts = htmlHygiene(CF_PAGE, CF_PAGE, "https://acme.com/contact", "Email [email protected]");
  assert.equal(facts.emailProtection.links, 1);
});
