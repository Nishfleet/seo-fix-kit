import assert from "node:assert/strict";
import test from "node:test";
import { NAV_LIMITS, clientOnlyMenuLinks, homePage, menuLinks, navFindings, navKey } from "./nav-rules.js";
import { robotsRules } from "./site-audit-rules.js";

const RUNS = 300;
const ORIGIN = "https://acme.example";
const PATHS = ["/", "/pricing", "/features", "/blog", "/docs", "/about", "/login", "/vs/rival", "/tools/x", "/careers"];

/** @param {number} seed */
function rng(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  return {
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => items[Math.floor(next() * items.length)],
    bool: (p = 0.5) => next() < p,
    subset(items) {
      return items.filter(() => next() < 0.5);
    }
  };
}

/** @param {(r: ReturnType<typeof rng>) => void} property */
function forAll(property) {
  for (let seed = 1; seed <= RUNS; seed += 1) {
    try {
      property(rng(seed * 2654435761));
    } catch (error) {
      error.message = `seed ${seed}: ${error.message}`;
      throw error;
    }
  }
}

const link = (path, nav = true, rel = "") => ({ href: `${ORIGIN}${path}`, nav, rel });
const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

function page(path, { menu = [], body = [], raw = null, robots = "", status = 200, staticWords = 400 } = {}) {
  const rendered = [...menu.map((p) => link(p, true)), ...body.map((p) => link(p, false))];
  const rawLinks = (raw ?? [...menu, ...body]).map((p) => ({ href: `${ORIGIN}${p}` }));
  return {
    url: `${ORIGIN}${path}`,
    status,
    rendered: { finalUrl: `${ORIGIN}${path}`, internalLinks: rendered, robots },
    static: { links: rawLinks, internalLinks: rawLinks, wordCount: staticWords, bodyText: words(staticWords) }
  };
}

function randomSite(r) {
  const menu = r.subset(PATHS.slice(1));
  const body = r.subset(PATHS.slice(1));
  const raw = r.bool() ? null : r.subset([...menu, ...body]);
  const home = page("/", { menu, body, raw, staticWords: r.pick([0, 20, 49, 50, 400]) });
  const others = r
    .subset(PATHS.slice(1))
    .map((path) => page(path, { robots: r.bool(0.3) ? "noindex" : "", status: r.pick([200, 200, 200, 404]) }));
  return [home, ...others];
}

const titles = (findings) => findings.map((finding) => finding.title).sort();

test("navKey ignores fragments, trailing slashes and case in the path", () => {
  assert.equal(navKey(`${ORIGIN}/Pricing/#plans`), navKey(`${ORIGIN}/pricing`));
  assert.equal(navKey(`${ORIGIN}/`), `${ORIGIN}/`);
  assert.notEqual(navKey(`${ORIGIN}/a?x=1`), navKey(`${ORIGIN}/a`));
  assert.equal(navKey("not a url"), "");
});

test("a mega menu mounted by JavaScript is flagged with the missing paths", () => {
  const home = page("/", { menu: ["/features", "/pricing", "/docs", "/blog"], raw: ["/blog"] });
  const [finding] = navFindings({ pages: [home] });
  assert.equal(finding.title, "Menu links need JavaScript");
  assert.equal(finding.severity, "warning");
  assert.match(finding.evidence, /3 of 4 menu links/);
  assert.match(finding.evidence, /\/features/);
});

test("one missing menu link (a cart badge) is not a client-only menu", () => {
  const home = page("/", {
    menu: ["/features", "/pricing", "/docs", "/blog", "/cart"],
    raw: ["/features", "/pricing", "/docs", "/blog"]
  });
  assert.deepEqual(titles(navFindings({ pages: [home] })), []);
});

test("an empty server shell is left to the page-text-needs-JavaScript check", () => {
  const home = page("/", { menu: ["/features", "/pricing", "/docs"], raw: [], staticWords: 10 });
  assert.deepEqual(titles(navFindings({ pages: [home] })), []);
});

test("menu links to noindex pages are flagged, sign-in links are not", () => {
  const pages = [
    page("/", { menu: ["/features", "/pricing", "/careers", "/login"] }),
    page("/careers", { robots: "noindex" }),
    page("/login", { robots: "noindex" }),
    page("/pricing")
  ];
  const finding = navFindings({ pages }).find((item) => item.title === "Menu links to pages kept out of search");
  assert.ok(finding);
  assert.match(finding.evidence, /\/careers/);
  assert.doesNotMatch(finding.evidence, /\/login/);
});

test("a crawled pricing page that only the footer links to is flagged", () => {
  const pages = [page("/", { menu: ["/features", "/docs", "/blog"], body: ["/pricing"] }), page("/pricing")];
  assert.deepEqual(titles(navFindings({ pages })), ["Pricing page is missing from the main menu"]);
  const linked = [page("/", { menu: ["/features", "/docs", "/pricing/"] }), page("/pricing")];
  assert.deepEqual(titles(navFindings({ pages: linked })), []);
});

test("a pricing page blocked by robots.txt or noindex is not asked into the menu", () => {
  const pages = [page("/", { menu: ["/features", "/docs", "/blog"] }), page("/pricing", { robots: "noindex" })];
  assert.deepEqual(titles(navFindings({ pages })), []);
  const rules = robotsRules({ ok: true, url: `${ORIGIN}/robots.txt`, body: "User-agent: *\nDisallow: /pricing" });
  assert.deepEqual(titles(navFindings({ pages: [pages[0], page("/pricing")], rules })), []);
});

test("property: no menu, no findings", () => {
  forAll((r) => {
    const pages = randomSite(r).map((item) => ({
      ...item,
      rendered: { ...item.rendered, internalLinks: item.rendered.internalLinks.map((l) => ({ ...l, nav: false })) }
    }));
    assert.deepEqual(navFindings({ pages }), []);
  });
});

test("property: a client-only link is never one the server HTML has", () => {
  forAll((r) => {
    const [home] = randomSite(r);
    const raw = new Set(home.static.links.map((l) => navKey(l.href)));
    for (const key of clientOnlyMenuLinks(home)) assert.ok(!raw.has(key), key);
    assert.ok(clientOnlyMenuLinks(home).length <= menuLinks(home).length);
  });
});

test("property: putting every menu link in the server HTML clears the JavaScript finding", () => {
  forAll((r) => {
    const pages = randomSite(r);
    const home = pages[0];
    const all = [...home.static.links, ...home.rendered.internalLinks.map((l) => ({ href: l.href }))];
    pages[0] = { ...home, static: { ...home.static, links: all, internalLinks: all } };
    assert.ok(!titles(navFindings({ pages })).includes("Menu links need JavaScript"));
  });
});

test("property: the JavaScript finding fires exactly at the documented thresholds", () => {
  forAll((r) => {
    const [home] = randomSite(r);
    const missing = clientOnlyMenuLinks(home).length;
    const menu = menuLinks(home).length;
    const expected =
      home.static.wordCount >= NAV_LIMITS.minStaticWords &&
      missing >= NAV_LIMITS.minMissing &&
      missing / menu >= NAV_LIMITS.minMissingShare;
    assert.equal(titles(navFindings({ pages: [home] })).includes("Menu links need JavaScript"), expected);
  });
});

test("property: findings do not depend on the order of the non-home pages", () => {
  forAll((r) => {
    const [home, ...rest] = randomSite(r);
    const shuffled = [...rest].sort(() => (r.bool() ? 1 : -1));
    assert.deepEqual(
      titles(navFindings({ pages: [home, ...rest] })),
      titles(navFindings({ pages: [home, ...shuffled] }))
    );
    assert.equal(homePage([...shuffled, home]), home);
  });
});

test("property: every finding is complete and names only menu paths", () => {
  forAll((r) => {
    const pages = randomSite(r);
    const menu = new Set(menuLinks(pages[0]).map((key) => new URL(key).pathname));
    for (const finding of navFindings({ pages })) {
      for (const field of ["title", "why", "evidence", "fix", "acceptance", "effort", "workType"])
        assert.ok(finding[field], field);
      if (finding.title !== "Pricing page is missing from the main menu") {
        const listed = finding.evidence.split(": ").at(-1).replace(/\.$/, "").split(", ");
        for (const path of listed) if (!/ more$/.test(path)) assert.ok(menu.has(path), path);
      }
    }
  });
});
