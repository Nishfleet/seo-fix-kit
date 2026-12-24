import assert from "node:assert/strict";
import test from "node:test";
import { categoryFindings, offerFindings, serviceCityAudit } from "../shared/local-offers.js";

const page = (url, { title = "", h1 = "", ctas = [], links = [], text = "" } = {}) => ({
  url,
  static: { title, h1s: h1 ? [h1] : [], links, bodyText: text },
  rendered: { title, h1s: h1 ? [h1] : [], links, bodyText: text, firstScreen: { ctas } }
});

test("a generic primary category is flagged when local-pack rivals use a specific one, with the suggestion", () => {
  const listing = {
    title: "Smith Legal",
    categories: { primaryCategory: { displayName: "Law firm" }, additionalCategories: [] }
  };
  const grid = {
    status: "ready",
    rivals: [
      { name: "Jones Injury", category: "Personal injury attorney" },
      { name: "Lee Law", category: "Personal injury attorney" },
      { name: "Kay Firm", category: "Law firm" }
    ]
  };
  const [finding] = categoryFindings({ listing, grid, pages: [] });
  assert.match(finding.title, /"Law firm" is broader/);
  assert.match(finding.fix, /"Personal injury attorney" \(used by 2 of your top 3 rivals\)/);
  const specific = { ...listing, categories: { primaryCategory: { displayName: "Personal injury attorney" } } };
  assert.deepEqual(categoryFindings({ listing: specific, grid, pages: [] }), []);
});

test("additional categories and service pages are matched in both directions", () => {
  const listing = {
    title: "Fix Co",
    categories: {
      primaryCategory: { displayName: "Roofing contractor" },
      additionalCategories: [{ displayName: "Gutter cleaning service" }, { displayName: "Skylight contractor" }]
    }
  };
  const pages = [
    page("https://fix.example/services/roofing/", { title: "Roofing", h1: "Roof repair and replacement" }),
    page("https://fix.example/services/gutter-cleaning/", { title: "Gutter cleaning", h1: "Gutter cleaning" }),
    page("https://fix.example/services/chimney-repair/", { title: "Chimney repair", h1: "Chimney repair" })
  ];
  const findings = categoryFindings({ listing, pages });
  const noPage = findings.find((finding) => /no matching page/.test(finding.title));
  assert.match(noPage.evidence, /"Skylight contractor"/);
  assert.doesNotMatch(noPage.evidence, /Gutter/);
  const noCategory = findings.find((finding) => /no matching category/.test(finding.title));
  assert.match(noCategory.evidence, /Chimney repair/);
  assert.doesNotMatch(noCategory.evidence, /gutter-cleaning/);
});

test("service pages whose only offer is a call or free consultation get a lead-magnet suggestion", () => {
  const pages = [
    page("https://law.example/practice-areas/car-accidents/", { ctas: ["Free consultation", "Call us"] }),
    page("https://law.example/practice-areas/wills/", {
      ctas: ["Free consultation"],
      links: [{ href: "https://law.example/tools/estate-cost-calculator/", text: "Estate cost calculator" }]
    }),
    page("https://law.example/about/", { ctas: ["Call us"] })
  ];
  const [finding] = offerFindings(pages);
  assert.match(finding.title, /A service page asks only for a call/);
  assert.match(finding.evidence, /car-accidents/);
  assert.doesNotMatch(finding.evidence, /wills/);
  assert.match(finding.fix, /calculator/);
});

test("service-in-town pages are checked for both names, ranges, local proof and a soft offer; missing pairs get questions", () => {
  const listing = {
    title: "Leeds Plumbing",
    storefrontAddress: { addressLines: ["12 Kirkgate"], locality: "Leeds" },
    serviceArea: { places: { placeInfos: [{ placeName: "Bradford, UK" }] } },
    categories: { primaryCategory: { displayName: "Plumber" } }
  };
  const page = {
    url: "https://plumb.example/services/boiler-repair-leeds/",
    static: {
      title: "Boiler repair in Leeds",
      h1s: ["Boiler repair in Leeds"],
      leadText: "Fast boiler repair across Leeds.",
      bodyText: "Fast boiler repair across Leeds. Most jobs cost £80–£250 and take 1-3 hours. Visit us at 12 Kirkgate.",
      links: []
    }
  };
  const audit = serviceCityAudit({ listing, host: "plumb.example", pages: [page] });
  assert.deepEqual(audit.cities, ["Leeds", "Bradford"]);
  const [checked] = audit.pages;
  assert.deepEqual(checked.gaps, ["no review from a customer in Leeds", "no next step for visitors not ready to call"]);
  assert.ok(audit.missing.some((row) => row.service === "Boiler repair" && row.city === "Bradford"));
  assert.match(audit.missing[0].questions[0], /How much does .* cost in/);
  assert.equal(audit.findings.length, 2);
});
