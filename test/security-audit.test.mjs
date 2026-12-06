import assert from "node:assert/strict";
import test from "node:test";
import { compareVersions, lookupEmailDns, securityFindings, vulnerableLibraries } from "../shared/security-audit.js";

const NOW = Date.parse("2026-12-04T00:00:00Z");
const home = (rendered = {}, headers = { "content-type": "text/html" }) => ({
  url: "https://shop.example/",
  finalUrl: "https://shop.example/",
  headers,
  rendered
});
const titles = (input) => securityFindings({ now: NOW, ...input }).map((item) => item.title);

test("library versions compare numerically and only known-vulnerable ones are flagged", () => {
  assert.equal(compareVersions("3.10.0", "3.5.0"), 1);
  assert.equal(compareVersions("3.5", "3.5.0"), 0);
  const flagged = vulnerableLibraries([
    { name: "jQuery", version: "1.12.4" },
    { name: "jQuery", version: "3.7.1" },
    { name: "Bootstrap", version: "4.1.3" },
    { name: "Bootstrap", version: "5.3.2" },
    { name: "AngularJS", version: "1.8.3" },
    { name: "Lodash", version: "4.17.21" }
  ]).map((item) => `${item.name} ${item.version}`);
  assert.deepEqual(flagged, ["jQuery 1.12.4", "Bootstrap 4.1.3", "AngularJS 1.8.3"]);
});

test("certificate, exposed files, email DNS, CSP, cookies and security.txt each raise one finding", () => {
  const soon = NOW / 1000 + 5 * 86400;
  const all = titles({
    home: home(
      { tls: { validTo: soon, protocol: "TLS 1.3" }, libraries: [{ name: "jQuery", version: "1.8.0" }] },
      {
        "content-type": "text/html",
        "set-cookie": "sid=…; Path=/"
      }
    ),
    probes: {
      "/.git/HEAD": { status: 200, body: "ref: refs/heads/main\n" },
      "/.env": { status: 200, body: "DB_PASSWORD=hunter2\n" },
      "/.well-known/security.txt": { status: 404, body: "" }
    },
    emailDns: { ok: true, domain: "shop.example", spf: [], dmarc: "v=DMARC1; p=none" }
  });
  assert.deepEqual(all.sort(), [
    "Cookies are missing security flags",
    "DMARC policy only monitors spoofed email",
    "Domain has no SPF record",
    "Front-end libraries with known vulnerabilities",
    "No Content-Security-Policy",
    "No security.txt",
    "Private files are publicly downloadable",
    "SSL certificate expires soon"
  ]);
});

test("a well-run site raises nothing, and an HTML 200 for /.env is not a leak", () => {
  const clean = titles({
    home: home(
      { tls: { validTo: NOW / 1000 + 90 * 86400, protocol: "TLS 1.3" }, libraries: [] },
      {
        "content-type": "text/html",
        "content-security-policy": "default-src 'self'",
        "set-cookie": "sid=…; Secure; HttpOnly; SameSite=Lax"
      }
    ),
    probes: {
      "/.git/HEAD": { status: 404, body: "" },
      "/.env": { status: 200, body: "<!doctype html><html>Not found</html>" },
      "/.well-known/security.txt": {
        status: 200,
        body: "Contact: mailto:a@shop.example\nExpires: 2027-05-01T00:00:00Z"
      }
    },
    emailDns: { ok: true, domain: "shop.example", spf: ["v=spf1 -all"], dmarc: "v=DMARC1; p=reject" }
  });
  assert.deepEqual(clean, []);
});

test("email DNS reads SPF and DMARC over DNS-over-HTTPS and survives a DNS failure", async () => {
  const answers = {
    "shop.example": [
      '"v=spf1 include:_spf.google.com ~all"',
      '"google-site-verification=x"',
      '"pinterest-site-verification=abc"'
    ],
    "_dmarc.shop.example": ['"v=DMARC1; p=quarantine"'],
    "default._bimi.shop.example": ['"v=BIMI1; l=https://shop.example/logo.svg;"']
  };
  const fetchImpl = async (url) => {
    const name = new URL(url).searchParams.get("name");
    return Response.json({ Answer: (answers[name] || []).map((data) => ({ data })) });
  };
  const dns = await lookupEmailDns(fetchImpl, "www.shop.example");
  assert.deepEqual(dns, {
    ok: true,
    domain: "shop.example",
    spf: ["v=spf1 include:_spf.google.com ~all"],
    dmarc: "v=DMARC1; p=quarantine",
    bimi: "v=BIMI1; l=https://shop.example/logo.svg;",
    pinterest: true
  });
  const failed = await lookupEmailDns(async () => new Response("", { status: 502 }), "shop.example");
  assert.equal(failed.ok, false);
  assert.deepEqual(securityFindings({ emailDns: failed, now: NOW }), []);
});
