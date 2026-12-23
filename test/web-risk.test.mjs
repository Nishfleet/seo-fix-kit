import assert from "node:assert/strict";
import test from "node:test";
import { webRiskForAudit } from "../worker/lib/web-risk.js";
import { webRiskFindings } from "../shared/entity-rules.js";
import { brandAuthority, lookupBrandAuthority, profileNetworks } from "../shared/brand-authority.js";
import { createTestD1 } from "./support/d1.mjs";

test("Web Risk is checked once per paid audit with a key, and a listed site gets a critical finding", async () => {
  const db = createTestD1();
  const row = { owner_email: "pro@acme.dev", target_url: "https://busy.dev/blog/post", access_mode: "self-serve" };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return Response.json({ threat: { threatTypes: ["SOCIAL_ENGINEERING"], expireTime: "2026-12-05T00:00:00Z" } });
  };
  assert.equal(await webRiskForAudit({ WAITLIST_DB: db }, row, { fetchImpl }), null, "no key, no call");
  const env = { WAITLIST_DB: db, GOOGLE_WEB_RISK_API_KEY: "k" };
  assert.equal(await webRiskForAudit(env, row, { fetchImpl }), null, "no paid plan, no call");
  assert.equal(calls.length, 0);

  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@acme.dev",
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const result = await webRiskForAudit(env, row, { fetchImpl });
  assert.deepEqual(result, { checked: true, url: "https://busy.dev/", threats: ["SOCIAL_ENGINEERING"] });
  const called = new URL(calls[0]);
  assert.equal(called.origin + called.pathname, "https://webrisk.googleapis.com/v1/uris:search");
  assert.equal(called.searchParams.get("uri"), "https://busy.dev/");
  assert.deepEqual(called.searchParams.getAll("threatTypes"), ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"]);

  const [finding] = webRiskFindings(result);
  assert.equal(finding.severity, "critical");
  assert.match(finding.evidence, /phishing or deceptive content/);
  assert.deepEqual(webRiskFindings({ checked: true, url: "https://busy.dev/", threats: [] }), []);
  assert.deepEqual(webRiskFindings(null), []);
});

test("brand authority scores Wikidata, Wikipedia, its readers, linked profiles and YouTube from free sources", async () => {
  const urls = [];
  const fetcher = async (url) => {
    urls.push(String(url));
    if (String(url).includes("wbgetentities")) {
      return Response.json({
        entities: {
          Q42: {
            sitelinks: { enwiki: { title: "Acme Tools" }, dewiki: { title: "Acme" }, commonswiki: { title: "x" } },
            claims: {
              P2002: [{ mainsnak: { datavalue: { value: "acme" } } }],
              P2397: [{ mainsnak: { datavalue: { value: "UCabcdefghijklmnopqrstuv" } } }]
            }
          }
        }
      });
    }
    if (String(url).includes("pageviews")) return Response.json({ items: [{ views: 900 }, { views: 300 }] });
    if (String(url).includes("youtube/v3/channels")) {
      assert.match(String(url), /id=UCabcdefghijklmnopqrstuv/);
      return Response.json({
        items: [{ snippet: { title: "Acme" }, statistics: { subscriberCount: "12000", videoCount: "40" } }]
      });
    }
    return new Response("", { status: 404 });
  };
  const result = await lookupBrandAuthority(fetcher, {
    wikidata: { checked: true, item: "Q42" },
    profiles: ["linkedin.com/company/acme", "github.com/acme"],
    youtubeApiKey: "k",
    now: Date.parse("2026-12-06T00:00:00Z")
  });
  assert.ok(urls.every((url) => !/google\.com\/search/.test(url)));
  const points = Object.fromEntries(result.signals.map((signal) => [signal.key, signal.points]));
  assert.deepEqual(points, { wikidata: 15, wikipedia: 20, languages: 2, views: 10, profiles: 12, youtube: 20 });
  assert.equal(result.score, 79);
  assert.match(
    urls.find((url) => url.includes("pageviews")),
    /en\.wikipedia\/all-access\/user\/Acme_Tools\/daily/
  );

  const none = brandAuthority({ wikidata: { checked: true, item: "" }, profiles: [] });
  assert.equal(none.score, 0);
  assert.ok(!none.signals.find((signal) => signal.key === "youtube").points);
  assert.equal(brandAuthority({ wikidata: null }), null);
  assert.deepEqual(profileNetworks(["twitter.com/acme", "x.com/acme", "example.com/about"]), ["X"]);
});

test("AI tool directories count as profiles and are suggested only to sites that sell an AI product", async () => {
  const { missingProfiles, siteKind } = await import("../shared/brand-authority.js");
  assert.deepEqual(
    profileNetworks([
      "theresanaiforthat.com/ai/acme/",
      "futurepedia.io/tool/acme",
      "toolify.ai/tool/acme",
      "toolify.ai/de/tool/acme",
      "futuretools.io/tools/acme",
      "topai.tools/t/acme"
    ]),
    ["Future Tools", "Futurepedia", "There's An AI For That", "TopAI.tools", "Toolify"].sort()
  );
  assert.deepEqual(profileNetworks(["theresanaiforthat.com/", "futurepedia.io/ai-tools/seo"]), []);

  const app = ["Organization", "SoftwareApplication"];
  assert.equal(siteKind({ schemaTypes: app, text: ["Acme | AI meeting notes"] }), "ai");
  assert.equal(siteKind({ schemaTypes: app, text: ["", "Write emails with GPT-4 in one click"] }), "ai");
  assert.equal(
    siteKind({ schemaTypes: app, text: ["Acme | Invoicing for plumbers", "Send invoices, get paid"] }),
    "software"
  );
  assert.equal(siteKind({ schemaTypes: app, text: ["Thai food and Shanghai tours"] }), "software");
  assert.equal(siteKind({ schemaTypes: ["Organization"], text: ["An AI agency"] }), "any");
  assert.equal(siteKind({ schemaTypes: ["Product"], text: ["AI-powered blender"] }), "store");

  const aiNames = ["There's An AI For That", "Futurepedia", "Toolify", "Future Tools", "TopAI.tools"];
  const ai = missingProfiles(["LinkedIn", "Crunchbase", "X", "YouTube"], "ai", 20).map((item) => item.network);
  assert.ok(aiNames.every((name) => ai.includes(name)));
  assert.ok(ai.includes("Product Hunt") && ai.includes("G2"));
  assert.ok(!ai.includes("Yelp"));
  const firstSix = missingProfiles([], "ai").map((item) => item.network);
  assert.ok(firstSix.includes("There's An AI For That") && firstSix.includes("Futurepedia"));
  for (const kind of ["software", "store", "local", "any"]) {
    const names = missingProfiles([], kind, 50).map((item) => item.network);
    assert.ok(!names.some((name) => aiNames.includes(name)), kind);
  }
  assert.ok(
    !missingProfiles(["There's An AI For That"], "ai", 50).some((item) => item.network === "There's An AI For That")
  );
});

test("brand authority knows more profile sites and suggests free ones that fit the kind of site", async () => {
  const { missingProfiles, siteKind } = await import("../shared/brand-authority.js");
  assert.deepEqual(
    profileNetworks([
      "producthunt.com/products/acme",
      "dev.to/acme",
      "indiehackers.com/product/acme",
      "alternativeto.net/software/acme",
      "wellfound.com/company/acme",
      "chromewebstore.google.com/detail/acme/abc",
      "uk.trustpilot.com/review/acme.com",
      "acme.substack.com"
    ]),
    ["AlternativeTo", "Chrome Web Store", "DEV", "Indie Hackers", "Product Hunt", "Substack", "Trustpilot", "Wellfound"]
  );
  assert.equal(siteKind({ schemaTypes: ["Organization", "SoftwareApplication"] }), "software");
  assert.equal(siteKind({ schemaTypes: ["https://schema.org/WebApplication"], local: true }), "software");
  assert.equal(siteKind({ schemaTypes: ["Organization"], local: true }), "local");
  assert.equal(siteKind({ schemaTypes: ["Product"] }), "store");
  assert.equal(siteKind({}), "any");

  const software = missingProfiles(["LinkedIn", "X"], "software").map((item) => item.network);
  assert.ok(software.includes("Product Hunt"));
  assert.ok(!software.includes("LinkedIn") && !software.includes("X"));
  assert.ok(!software.includes("Yelp"));
  const local = missingProfiles([], "local").map((item) => item.network);
  assert.ok(local.includes("Yelp"));
  assert.ok(!local.includes("Product Hunt"));
  assert.ok(missingProfiles([], "any").every((item) => item.url.startsWith("https://")));

  const report = brandAuthority({
    wikidata: { checked: true, item: "" },
    profiles: ["producthunt.com/products/acme", "linkedin.com/company/acme"],
    kind: "software"
  });
  assert.deepEqual(report.networks, ["LinkedIn", "Product Hunt"]);
  assert.equal(report.signals.find((signal) => signal.key === "profiles").points, 6);
  assert.ok(report.missing.length > 0 && report.missing.length <= 6);
  assert.ok(!report.missing.some((item) => ["LinkedIn", "Product Hunt"].includes(item.network)));
});

test("Wikidata GitHub and Crunchbase IDs count as linked profiles", async () => {
  const { wikidataDetails } = await import("../shared/brand-authority.js");
  const claim = (value) => [{ mainsnak: { datavalue: { value } } }];
  const details = wikidataDetails({ sitelinks: {}, claims: { P2037: claim("acme"), P2088: claim("acme-inc") } });
  assert.deepEqual(profileNetworks(details.profiles), ["Crunchbase", "GitHub"]);
});
