import assert from "node:assert/strict";
import test from "node:test";
import { categoryFindings, offerFindings } from "../shared/local-offers.js";
import { reviewFocus, reviewRequestKit } from "../shared/review-requests.js";
import { updateClickWindows, updateImpact, updateWindows } from "../shared/google-updates.js";
import { sellsPostsSignals } from "../shared/backlink-audit.js";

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

const location = (title, placeId, total, dates) => ({
  title,
  websiteUri: `https://chain.example/locations/${placeId}`,
  metadata: { placeId },
  reviews: { totalReviewCount: total, reviews: dates.map((createTime) => ({ createTime })) }
});

test("review requests go to the location trailing the fastest local rival most, picked per month", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const locations = [
    location("Downtown", "ChIJdowntown123", 120, [
      "2026-09-05",
      "2026-10-02",
      "2026-10-20",
      "2026-11-11",
      "2026-11-28",
      "2026-11-29"
    ]),
    location("Uptown", "ChIJuptown12345", 40, ["2026-11-03", "2026-12-15"])
  ];
  const trend = { rivals: [{ name: "Rival Pizza", perMonth: 6 }] };
  const focus = reviewFocus({ locations, host: "chain.example", trend, now });
  assert.equal(focus.name, "Uptown");
  assert.equal(focus.month, "2026-12");
  assert.equal(focus.benchmarkFrom, "rival");
  assert.match(focus.reason, /Rival Pizza, your fastest local rival, gets about 6/);
  assert.match(focus.link, /ChIJuptown12345/);
  const kit = reviewRequestKit({ locations, host: "chain.example", trend, now });
  assert.equal(kit.businessName, "Uptown");
  assert.match(kit.templates.emailBody, /ChIJuptown12345/);
  const single = reviewRequestKit({ listing: locations[0], locations: [locations[0]], host: "chain.example", now });
  assert.equal(single.focus, undefined);
  const noRival = reviewFocus({ locations, host: "chain.example", now });
  assert.equal(noRival.benchmarkFrom, "locations");
  assert.equal(noRival.name, "Uptown");
});

test("update cards say still rolling, then judge-after, then compare before and after", () => {
  assert.equal(updateWindows({ start: "2026-12-08", end: "" }, "2026-12-21").state, "rolling");
  const settling = updateWindows({ start: "2026-12-02", end: "2026-12-18" }, "2026-12-21");
  assert.equal(settling.state, "settling");
  assert.equal(settling.judgeAfter, "2026-12-25");
  const updates = [
    { id: "nov", name: "November 2026 core update", kind: "core", start: "2026-11-01", end: "2026-11-10", url: "" }
  ];
  const history = [];
  for (let day = Date.parse("2026-10-01"); day <= Date.parse("2026-12-18"); day += 86_400_000) {
    const key = new Date(day).toISOString().slice(0, 10);
    history.push({ day: key, clicks: key < "2026-11-01" ? 100 : 80 });
  }
  const clicks = updateClickWindows(updates, history, "2026-12-18");
  assert.deepEqual(clicks.nov, { before: 100, after: 80, afterDays: 28 });
  const snapshots = [
    {
      checkedAt: "2026-10-30T00:00:00Z",
      performance: { through: "2026-10-28", days: 28, calls: 56 },
      grid: { keywords: [{ top3: 10, points: 20 }] }
    },
    {
      checkedAt: "2026-12-10T00:00:00Z",
      performance: { through: "2026-12-08", days: 20, calls: 20 },
      grid: { keywords: [{ top3: 5, points: 20 }] }
    }
  ];
  const [card] = updateImpact({ updates, today: "2026-12-18", clicks, snapshots });
  assert.equal(card.state, "ready");
  assert.deepEqual(
    card.metrics.map((metric) => [metric.key, metric.before, metric.after, metric.change]),
    [
      ["clicks", 100, 80, -20],
      ["calls", 2, 1, -50],
      ["grid", 50, 25, -25]
    ]
  );
  assert.deepEqual(updateImpact({ updates, today: "2026-12-18", clicks: null, snapshots: [] }), []);
});

test("linking pages that openly sell posts are spotted from their links", () => {
  const links = [
    { href: "https://blog.example/write-for-us/", anchorText: "Write for us" },
    { href: "https://blog.example/media-kit", anchorText: "Advertise with us" },
    { href: "https://blog.example/post", anchorText: "Post" }
  ];
  assert.deepEqual(sellsPostsSignals(links, "https://blog.example/post"), ["write-for-us page", "advertise page"]);
  const farm = Array.from({ length: 160 }, (_, index) => ({ href: `https://site${index}.example/`, anchorText: "x" }));
  assert.deepEqual(sellsPostsSignals(farm, "https://farm.example/"), ["160 outbound links to 160 sites"]);
  assert.deepEqual(sellsPostsSignals(links.slice(2), "https://blog.example/post"), []);
});
