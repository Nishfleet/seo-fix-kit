import fc from "fast-check";
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  ALLOWANCE_COVERS,
  allowanceSummary,
  spendByFeature,
  spendFeature,
  spendLinesShown
} from "../shared/pricing-flags.js";
import { dataAllowanceForOwner } from "../worker/lib/spend-budget.js";
import { createTestD1 } from "./support/d1.mjs";
import { SOCIAL_LEADS_ENABLED } from "../shared/feature-switches.js";

const FEATURE_WORDS = {
  "AI answers": "AI answers",
  "Rank checks and AI Overviews": "rank checks",
  "Maps grid": "Maps grid",
  "Amazon search positions": "Amazon search positions",
  "Search volumes": "search volumes",
  "Backlink research": "backlink research",
  "Competitor ads": "competitor ads",
  "Keyword and traffic research": "traffic",
  "Content scores": "content scores",
  "Local citation checks": "local citation checks",
  "AI drafts": "AI drafts",
  "Social lead searches": "social lead searches"
};

const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".js") ? [`${dir}/${entry.name}`] : []
    );

test("every spend line the worker records is a named feature that the allowance copy covers", () => {
  const tags = new Set();
  for (const file of walk("worker")) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/(?:recordSpend|refundSpend)\(env, [^,]+, "([a-z0-9-]+)"/g)) tags.add(match[1]);
    for (const match of source.matchAll(/withAllowance\(env, who, "([a-z0-9-]+)"/g)) tags.add(match[1]);
    for (const match of source.matchAll(/withAllowance\(env, who, [^)]*\? "([a-z0-9-]+)" : "([a-z0-9-]+)"/g))
      tags.add(match[1]).add(match[2]);
    for (const match of source.matchAll(
      /(?:recordSpend\(env, [^,]+|withAllowance\(env, who), `\$\{[^}]+\}(-[a-z-]+)`/g
    ))
      for (const provider of ["dataforseo", "serper", "litescrape"]) tags.add(`${provider}${match[1]}`);
  }
  for (const provider of ["dataforseo", "serper", "litescrape"]) tags.add(provider);
  assert.ok(tags.size > 15, `found ${tags.size} spend lines`);
  for (const tag of tags) {
    const feature = spendFeature(tag);
    assert.notEqual(feature, "Other lookups", `${tag} needs a feature in SPEND_FEATURES`);
    if (feature === "Social lead searches" && !SOCIAL_LEADS_ENABLED) continue;
    assert.ok(ALLOWANCE_COVERS.includes(FEATURE_WORDS[feature]), `the allowance copy must mention ${feature}`);
  }
});

test("allowance copy says what it covers and no longer claims everything else keeps working", () => {
  for (const file of [
    "worker/lib/lifecycle-emails.js",
    "src/components/DataAllowanceMeter.jsx",
    "src/pages/billing/BillingExtras.jsx",
    "worker/lib/plan-pricing.js",
    "worker/routes/pages/pricing.js"
  ]) {
    const source = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(source, /Everything else (?:in your reports )?keeps working/, file);
    assert.doesNotMatch(source, /AI Overviews and the Maps grid(?: pause|\.)/, file);
    assert.match(source, /AI answers|ALLOWANCE_COVERS/, `${file} names AI answers`);
  }
  const pageFiles = fs.readdirSync("worker/routes/pages").map((name) => `worker/routes/pages/${name}`);
  for (const file of ["worker/routes/pages.js", ...pageFiles]) {
    const source = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(source, /Everything else (?:in your reports )?keeps working/, file);
    assert.doesNotMatch(source, /AI Overviews and the Maps grid(?: pause|\.)/, file);
  }
  for (const file of [
    "src/pages/beta/AiVisibilityPage.jsx",
    "src/pages/report/ResearchPanel.jsx",
    "src/pages/report/CompetitorAdsPanel.jsx"
  ])
    assert.match(fs.readFileSync(file, "utf8"), /<DataAllowanceMeter \/>/, `${file} shows the meter`);
});

test("the billing allowance splits this month's spend by feature", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-07T12:00:00Z");
  const owner = "pro@example.com";
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z"
  });
  const spend = (vendor, usd, month = "2026-12") =>
    db.insert("vendor_spend", { owner_email: owner, month, vendor, calls: 1, usd, updated_at: "2026-12-07T00:00:00Z" });
  spend("dataforseo-ai-answers", 0.9);
  spend("dataforseo", 0.4);
  spend("dataforseo-rank-queue", 0.2);
  spend("dataforseo-labs", 0.25);
  spend("anthropic-review-replies", 0.1);
  spend("dataforseo-ai-lookups", 0.3);
  spend("dataforseo-serp-results", 0.05);
  spend("dataforseo-labs", 3, "2026-11");
  const allowance = await dataAllowanceForOwner({ WAITLIST_DB: db }, owner, "self-serve", now);
  assert.deepEqual(
    allowance.byFeature.map((row) => [row.feature, row.usd]),
    [
      ["AI answers", 1.2],
      ["Rank checks and AI Overviews", 0.6],
      ["Keyword and traffic research", 0.3],
      ["AI drafts", 0.1]
    ]
  );
  assert.deepEqual(spendByFeature([{ vendor: "mystery", usd: 0.004, calls: 1 }]), [
    { feature: "Other lookups", usd: 0.004, calls: 1 }
  ]);
});

test("the Billing spend lines add up to the spent figure, sub-cent features and the long tail included", () => {
  const rows = [
    ["dataforseo", 0.412],
    ["dataforseo-rank-queue", 0.1],
    ["serper-maps", 0.24],
    ["dataforseo-volume", 0.181],
    ["dataforseo-labs", 0.15],
    ["dataforseo-backlinks", 0.122],
    ["dataforseo-content-score", 0.065],
    ["anthropic-review-replies", 0.06],
    ["dataforseo-ai-answers", 0.004],
    ["local-citation", 0.004]
  ].map(([vendor, usd]) => ({ vendor, usd, calls: 1 }));
  const lines = spendByFeature(rows);
  const spent = allowanceSummary({ budgetUsd: 5, spentUsd: rows.reduce((sum, row) => sum + row.usd, 0) }).spentUsd;
  assert.equal(spent, 1.34);
  assert.ok(lines.some((line) => line.feature === "AI answers" && line.usd === 0.004));
  assert.ok(Math.abs(lines.reduce((sum, line) => sum + line.usd, 0) - spent) <= 0.01);
  const shown = spendLinesShown(lines, spent);
  assert.equal(shown.length, 6);
  assert.equal(shown.at(-1).feature, "Everything else");
  assert.equal(Number(shown.reduce((sum, line) => sum + line.usd, 0).toFixed(2)), spent);
  const few = spendLinesShown(spendByFeature(rows.slice(0, 2)), 0.51);
  assert.deepEqual(few, [{ feature: "Rank checks and AI Overviews", usd: 0.51 }]);
  const tiny = spendLinesShown(spendByFeature([{ vendor: "mystery", usd: 0.004, calls: 1 }]), 0.01);
  assert.deepEqual(tiny, [{ feature: "Everything else", usd: 0.01 }]);
});

test("the Billing spend lines always add up to the spent figure to the cent", () => {
  const vendors = [
    "dataforseo",
    "serper-maps",
    "dataforseo-volume",
    "dataforseo-labs",
    "dataforseo-backlinks",
    "dataforseo-content-score",
    "anthropic-review-replies",
    "dataforseo-ai-answers",
    "local-citation",
    "dataforseo-ads",
    "mystery"
  ];
  fc.assert(
    fc.property(
      fc.array(fc.record({ vendor: fc.constantFrom(...vendors), usd: fc.double({ min: 0, max: 5, noNaN: true }) }), {
        maxLength: 30
      }),
      (rows) => {
        const spent = allowanceSummary({
          budgetUsd: 50,
          spentUsd: rows.reduce((sum, row) => sum + row.usd, 0)
        }).spentUsd;
        const shown = spendLinesShown(spendByFeature(rows.map((row) => ({ ...row, calls: 1 }))), spent);
        const cents = shown.reduce((sum, line) => sum + Math.round(line.usd * 100), 0);
        assert.equal(cents, Math.round(spent * 100));
        assert.ok(shown.length <= 6);
        assert.ok(shown.every((line) => line.usd > 0 && Number.isInteger(Math.round(line.usd * 100))));
      }
    ),
    { numRuns: 2000 }
  );
});
