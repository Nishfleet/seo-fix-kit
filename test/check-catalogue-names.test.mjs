import assert from "node:assert/strict";
import test from "node:test";
import { FILE_AREAS, TITLE_AREAS, checkArea } from "../server/check-areas.js";
import { CHECK_AREAS, CHECK_CATALOGUE, RAISED_CHECKS, checkName } from "../shared/check-catalogue.js";
import { areaTopics } from "../worker/lib/find-keywords.js";

const names = CHECK_CATALOGUE.map((check) => checkName(check.title));

test("a check nobody gave an area stops the catalogue build", () => {
  assert.throws(() => checkArea("A check added today", "audit/rules/page-basics.js"), /No area for the check/);
  assert.equal(checkArea("A check added today", "security-audit.js"), "security");
});

test("every listed area is real, has search wording, and no classification is left over", () => {
  const ids = new Set(CHECK_AREAS.map((area) => area.id));
  for (const area of [...FILE_AREAS.values(), ...TITLE_AREAS.values()]) assert.ok(ids.has(area), area);
  for (const id of ids) assert.ok(areaTopics(id), `${id} has search wording`);
  const raised = new Set(RAISED_CHECKS.map((check) => check.title));
  assert.deepEqual(
    [...TITLE_AREAS.keys()].filter((title) => !raised.has(title)),
    []
  );
});

test("security, search, analytics and local problems are not filed under titles or AI", () => {
  const area = new Map(RAISED_CHECKS.map((check) => [check.title, check.area]));
  for (const [title, expected] of [
    ["Forms send data over plain HTTP", "security"],
    ["Googlebot is shown spam that visitors never see", "security"],
    ["Google lists this site as unsafe", "security"],
    ["The BIMI logo record has no effect without an enforcing DMARC policy", "security"],
    ["GA4 sees far fewer search visits than Google sends", "analytics"],
    ["Server ignores conditional requests and never answers 304", "speed"],
    ["Your site's authority is … points below the businesses you compete with", "links"],
    ["The site points to an App Store app that doesn't exist", "brand"],
    ["Reviewers often complain about …", "local"]
  ])
    assert.equal(area.get(title), expected, title);
});

test("file and attribute names are written one way in every check name", () => {
  const spellings = new Map();
  for (const name of names)
    for (const [word] of name.matchAll(/\b(?:hreflang|[\w-]+\.(?:txt|xml|json))\b/gi)) {
      const key = word.toLowerCase();
      spellings.set(key, (spellings.get(key) || new Set()).add(word));
    }
  assert.ok(spellings.has("robots.txt") && spellings.has("hreflang"));
  assert.deepEqual(
    [...spellings.values()].filter((set) => set.size > 1).map((set) => [...set]),
    []
  );
});

const landmark = (kind) => `Accessibility: Document should not have more than one ${kind} landmark`;

const DISTINCT = [
  [landmark("banner"), landmark("contentinfo")],
  [landmark("banner"), landmark("main")],
  [landmark("contentinfo"), landmark("main")],
  [
    'Accessibility: [role="img"] and [role="image"] elements must have alternative text',
    "Accessibility: <svg> elements with an img or image role must have alternative text"
  ],
  ["Your site blocks AI shopping agents that browse like Chrome", "AI shopping agents browse your site like Chrome"],
  ["Product markup currency doesn't match the price shown", "Product markup price doesn't match the price shown"]
];

const IDLE = new Set("a an and are at be by does for from have in is it of on or that the to your with".split(" "));

const words = (name) =>
  new Set(
    name
      .replace(/^Lighthouse: /, "")
      .toLowerCase()
      .replace(/\bwithout\b/g, "no")
      .split(/[^a-z0-9]+/)
      .filter((word) => word && !IDLE.has(word))
      .map((word) => word.replace(/(?<!s)s$/, ""))
  );

test("no problem is listed twice under the same or nearly the same name", () => {
  const distinct = new Set(DISTINCT.map((pair) => [...pair].sort().join("|")));
  const sets = names.map(words);
  const twins = [];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      const shared = [...sets[i]].filter((word) => sets[j].has(word)).length;
      const alike = shared / (sets[i].size + sets[j].size - shared) >= 0.8;
      const [short, long] = [names[i], names[j]].sort((a, b) => a.length - b.length);
      const qualified = long.toLowerCase().startsWith(`${short.toLowerCase()},`);
      if ((alike || qualified) && !distinct.has([names[i], names[j]].sort().join("|")))
        twins.push([names[i], names[j]]);
    }
  assert.deepEqual(twins, []);
});

test("one problem raised under two titles is published once with its strongest severity", () => {
  const wanted = "GA4 sees far fewer search visits than Google sends";
  const published = CHECK_CATALOGUE.filter((check) => checkName(check.title) === wanted);
  assert.equal(published.length, 1);
  assert.equal(published[0].severity, "warning");
});
