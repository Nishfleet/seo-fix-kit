import assert from "node:assert/strict";
import test from "node:test";
import { helpDocsBehindSignIn, siteLinkFacts, siteLinkFindings } from "../shared/audit/rules/site-links.js";

const START = "https://acme.dev/";
const page = (url, extra = {}) => ({ url, status: 200, finalUrl: url, linkChecks: [], ...extra });

test("help and docs addresses that end on a sign-in page are found, from crawled pages and checked links", () => {
  const pages = [
    page("https://acme.dev/", {
      linkChecks: [
        {
          url: "https://acme.dev/help/setup",
          kind: "internal",
          status: 200,
          redirected: true,
          finalUrl: "https://acme.dev/login?next=/help/setup"
        },
        {
          url: "https://docs.acme.dev/start",
          kind: "external",
          status: 200,
          redirected: true,
          finalUrl: "https://app.acme.dev/auth/sign-in"
        },
        {
          url: "https://acme.dev/pricing",
          kind: "internal",
          status: 200,
          redirected: true,
          finalUrl: "https://acme.dev/login"
        },
        { url: "https://acme.dev/docs/api", kind: "internal", status: 200, finalUrl: "https://acme.dev/docs/api" },
        {
          url: "https://other.example/help",
          kind: "external",
          status: 200,
          redirected: true,
          finalUrl: "https://other.example/login"
        }
      ]
    }),
    page("https://acme.dev/support", { finalUrl: "https://acme.dev/signin" })
  ];
  assert.deepEqual(
    helpDocsBehindSignIn(pages, START).map((row) => row.url),
    ["https://acme.dev/help/setup", "https://docs.acme.dev/start", "https://acme.dev/support"]
  );
});

test("the finding names each address and where it ends, and stays quiet when docs are public", () => {
  const findings = [];
  const pages = [
    page("https://acme.dev/", {
      linkChecks: [
        {
          url: "https://acme.dev/help",
          kind: "internal",
          status: 200,
          redirected: true,
          finalUrl: "https://acme.dev/login"
        }
      ]
    })
  ];
  siteLinkFindings({ pages, startUrl: START }, siteLinkFacts(pages), (finding) => findings.push(finding));
  const found = findings.find((finding) => finding.title === "Help docs send visitors to a sign-in page");
  assert.ok(found);
  assert.equal(found.severity, "warning");
  assert.match(found.evidence, /acme\.dev\/help ends on .*acme\.dev\/login/);

  const quiet = [];
  const open = [
    page("https://acme.dev/", { linkChecks: [{ url: "https://acme.dev/help", kind: "internal", status: 200 }] })
  ];
  siteLinkFindings({ pages: open, startUrl: START }, siteLinkFacts(open), (finding) => quiet.push(finding));
  assert.ok(!quiet.some((finding) => finding.title === "Help docs send visitors to a sign-in page"));
});
