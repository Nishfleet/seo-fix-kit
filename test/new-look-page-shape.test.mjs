import { INTEGRATION_STEP_NAMES } from "../worker/lib/integration-step-names.js";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  BRAND_COLOURS,
  EXAMPLE_SITE,
  FEW_CHECKS,
  SITE_COLOURS,
  audienceMap,
  changelogWeeks,
  weekLabel,
  contrastRatio,
  heroArtFor,
  issueChecks,
  squareCounts
} from "../worker/lib/new-look-art.js";
import {
  closingHtml,
  withBand,
  withClosing,
  withHeroActions,
  withHeroArt,
  withHeroScale,
  withHubClass,
  withPageShape
} from "../worker/lib/new-look-shape.js";
import { CHANGELOG, COMPARISONS } from "../shared/acquisition-pages.js";
import { CHECK_CATALOGUE } from "../shared/check-catalogue.js";
import { AGENT_SKILLS } from "../shared/agent-skills.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { ISSUE_LIBRARY } from "../shared/issue-library.js";
import { issueSlugFor } from "../shared/issue-match.js";
import { INTEGRATIONS } from "../shared/integrations-catalog.js";

const FAMILY_PAGES = [
  "/tools",
  "/tools/redirect-checker",
  "/issues",
  "/issues/broken-links",
  "/glossary",
  "/glossary/canonical-tag",
  "/vs/screaming-frog",
  "/shopify-seo-audit",
  "/small-business-seo-audit",
  "/best-seo-tools-for-agencies",
  "/integrations",
  "/integrations/microsoft-clarity",
  "/templates",
  "/changelog",
  "/about",
  "/press",
  "/security",
  "/accessibility",
  "/pricing"
];

test("the example site's crawl map, problems and score add up", () => {
  const counts = squareCounts(EXAMPLE_SITE.pages);
  assert.equal(EXAMPLE_SITE.pages.length, counts.bad + counts.warn + counts.fixed + counts.fine);
  const pagesFor = (tone) =>
    EXAMPLE_SITE.problems.filter((problem) => problem.tone === tone).reduce((sum, problem) => sum + problem.pages, 0);
  assert.equal(counts.bad, pagesFor("bad"));
  assert.equal(counts.warn, pagesFor("warn"));
  assert.equal(EXAMPLE_SITE.trend.at(-1), EXAMPLE_SITE.score);
  const after = EXAMPLE_SITE.score + EXAMPLE_SITE.problems.reduce((sum, problem) => sum + problem.points, 0);
  assert.equal(after, 82, "the agencies sample report shows the same site going from 71 to 82");
  const store = squareCounts(
    audienceMap("/shopify-seo-audit")
      .groups.map(([, pattern]) => pattern)
      .join("")
  );
  assert.deepEqual(store, counts, "the Shopify map is the same example store, grouped by page type");
  const map = heroArtFor("/shopify-seo-audit");
  assert.equal((map.match(/<i class="sq-bad"><\/i>/g) || []).length, counts.bad + 1);
  assert.match(map, new RegExp(`${counts.bad} losing points.*${counts.warn} warnings.*${counts.fine} fine`));
  assert.match(map, new RegExp(`${EXAMPLE_SITE.score} → ${after}`));
});

const USE_CASE_PAGES = [
  "/shopify-seo-audit",
  "/small-business-seo-audit",
  "/wordpress-seo-audit",
  "/webflow-seo-audit",
  "/rendered-vs-static-seo-audit",
  "/ai-answer-readiness",
  "/best-seo-tools-for-agencies"
];

test("each audience's crawl map groups its own kinds of page, and every row, legend and total adds up", () => {
  const groupings = new Set();
  for (const path of USE_CASE_PAGES) {
    const map = audienceMap(path);
    assert.ok(map, path);
    groupings.add(map.groups.map(([name]) => name).join("|"));
    const art = heroArtFor(path);
    const rows = [...art.matchAll(/<li><span>[^<]+<\/span><span class="art-map">([^]*?)<\/span><b>(\d+)<\/b><\/li>/g)];
    assert.equal(rows.length, map.groups.length, path);
    for (const [, squares, count] of rows) assert.equal((squares.match(/<i\b/g) || []).length, Number(count), path);
    const total = rows.reduce((sum, row) => sum + Number(row[2]), 0);
    const legend = [...art.matchAll(/<p class="art-legend">([^]*?)<\/p>/g)][0][1];
    const legendTotal = [...legend.matchAll(/<\/i>(\d+) /g)].reduce((sum, match) => sum + Number(match[1]), 0);
    assert.equal(legendTotal, total, path);
    assert.match(art, /<p class="art-note">Example/, path);
    assert.ok(map.groups.length <= 4, `${path} keeps every row on a phone`);
  }
  assert.equal(groupings.size, USE_CASE_PAGES.length, "no two audiences share one map");
  assert.match(heroArtFor("/shopify-seo-audit"), /Products[^]*Collections/);
  assert.match(heroArtFor("/wordpress-seo-audit"), /Tag pages/);
});

test("a comparison's picture is its own which-to-pick advice, never the strengths listed below it", () => {
  const pictures = new Set();
  for (const comparison of COMPARISONS) {
    const art = heroArtFor(`/vs/${comparison.slug}`);
    assert.ok(art, comparison.slug);
    pictures.add(art);
    const [theirs, ours] = comparison.bestFor.split(/(?<=[.!?])\s+(?=[A-Z])/);
    const html = (text) => text.replace(/'/g, "&#39;").replace(/"/g, "&quot;");
    assert.ok(art.includes(`<p>${html(theirs)}</p>`), comparison.slug);
    assert.ok(art.includes(`<p>${html(ours)}</p>`), comparison.slug);
    for (const strength of [...comparison.theyWin, ...comparison.weWin])
      assert.ok(!art.includes(html(strength)), `${comparison.slug}: ${strength}`);
  }
  assert.equal(pictures.size, COMPARISONS.length);
  assert.equal(heroArtFor("/vs"), "", "the hub opens with its own tool-by-tool band");
});

test("an issue picture counts the real audit checks behind that issue, by severity", () => {
  const pictures = new Set();
  for (const entry of ISSUE_LIBRARY) {
    const checks = issueChecks(entry);
    assert.deepEqual(
      new Set(checks.map((check) => check.title)),
      new Set(CHECK_CATALOGUE.filter((check) => issueSlugFor(check.title) === entry.slug).map((check) => check.title)),
      entry.slug
    );
    const art = heroArtFor(`/issues/${entry.slug}`);
    if (!checks.length) {
      assert.equal(art, "", entry.slug);
      continue;
    }
    pictures.add(art);
    if (checks.length <= FEW_CHECKS) continue;
    const squares = art.slice(art.indexOf("art-checks-map"), art.indexOf("art-legend"));
    assert.equal((squares.match(/<i\b/g) || []).length, checks.length, entry.slug);
    const legend = [...art.matchAll(/<\/i>(\d+) (critical|warnings?|notices?)</g)];
    assert.equal(
      legend.reduce((sum, match) => sum + Number(match[1]), 0),
      checks.length,
      entry.slug
    );
    assert.match(art, new RegExp(`<span>${checks.length} checks? in the audit</span>`), entry.slug);
    assert.doesNotMatch(art, /art-evidence|art-layer/, `${entry.slug} leaves the evidence and fix to the page`);
  }
  assert.ok(pictures.size >= ISSUE_LIBRARY.length - 2);
});

test("the press picture shows the logo and the logo's own colours, and the about page keeps its own picture", () => {
  const logo = readFileSync(new URL("../public/brand/logo.svg", import.meta.url), "utf8");
  const fills = new Set([...logo.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((match) => match[1]));
  assert.deepEqual(new Set(BRAND_COLOURS.map(([, hex]) => hex)), fills);
  const press = heroArtFor("/press");
  assert.match(press, /<img src="\/brand\/logo\.svg" alt=""/);
  for (const [, hex] of BRAND_COLOURS) assert.ok(press.includes(hex), hex);
  assert.notEqual(press, heroArtFor("/about"));
});

test("the accessibility picture measures contrast on the site's own colour tokens, each above the AA minimum", () => {
  const css = readFileSync(new URL("../src/design/new-look-site.css", import.meta.url), "utf8");
  const token = (name) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)[1];
  const tokens = new Set(["ink", "ink-3", "surface-well", "surface-card", "accent"].map(token));
  for (const [name, ink, ground] of SITE_COLOURS) {
    assert.ok(tokens.has(ink) || ink === "#ffffff", name);
    assert.ok(tokens.has(ground), name);
    assert.ok(contrastRatio(ink, ground) >= 4.5, name);
  }
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.match(heroArtFor("/accessibility"), new RegExp(`${contrastRatio("#1a2b42", "#ffffff")}:1`));
});

test("an integration picture names every setup step beside its number and the plan, not the first thing it does", () => {
  for (const item of INTEGRATIONS) {
    const art = heroArtFor(`/integrations/${item.slug}`);
    const steps = item.steps?.length || 1;
    const names = INTEGRATION_STEP_NAMES[item.slug];
    assert.equal(names?.length, steps, item.slug);
    assert.ok(
      names.every((name) => name.split(" ").length <= 3),
      item.slug
    );
    const list = /<b class="art-steps">((?:<span><i>\d+<\/i>[^<]+<\/span>)+)<\/b>/.exec(art);
    assert.ok(list, item.slug);
    assert.equal((list[1].match(/<i>/g) || []).length, steps, item.slug);
    assert.match(art, /<li><span>Plan<\/span><em>[^<]+<\/em><\/li>/, item.slug);
    assert.match(art, new RegExp(`<span>${item.status === "soon" ? "Coming soon" : "Connected"}</span>`), item.slug);
    if (item.does?.[0]) assert.ok(!art.includes(item.does[0].replace(/'/g, "&#39;").slice(0, 40)), item.slug);
  }
});

test("an issue with three checks or fewer lists every check with its area and severity instead of a strip of squares", () => {
  let few = 0;
  for (const entry of ISSUE_LIBRARY) {
    const checks = issueChecks(entry);
    if (!checks.length || checks.length > FEW_CHECKS) continue;
    few += 1;
    const art = heroArtFor(`/issues/${entry.slug}`);
    assert.doesNotMatch(art, /art-checks-map|art-legend/, entry.slug);
    const rows = [
      ...art.matchAll(
        /<li class="art-row">[^]*?<strong>([^<]+)<\/strong><small>([^<]+)<\/small><\/span><em>(\w+)<\/em><\/li>/g
      )
    ];
    assert.equal(rows.length, checks.length, entry.slug);
    assert.deepEqual(
      rows.map((row) => row[3].toLowerCase()),
      checks.map((check) => check.severity),
      entry.slug
    );
    assert.match(art, new RegExp(`<strong>${checks.length} of ${CHECK_CATALOGUE.length} checks</strong>`), entry.slug);
  }
  assert.ok(few >= 10, "most single-topic issues have one to three checks");
});

test("the changelog picture counts every listed change, one square per change", () => {
  const weeks = changelogWeeks();
  const total = CHANGELOG.reduce((sum, entry) => sum + entry.items.length, 0);
  if (weeks.length === changelogWeeks(CHANGELOG, Infinity).length)
    assert.equal(
      weeks.reduce((sum, week) => sum + week.count, 0),
      total
    );
  const art = heroArtFor("/changelog");
  const squares = (art.match(/<i><\/i>/g) || []).length;
  assert.equal(
    squares,
    weeks.reduce((sum, week) => sum + week.count, 0)
  );
  assert.match(art, new RegExp(`${squares} changes in`));
});

test("the changelog picture names the year of a week from an earlier year, and only then", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  assert.equal(weekLabel("2026-12-21", now), "21 December 2026");
  assert.equal(weekLabel("2027-01-04", now), "4 January");
  const art = heroArtFor("/changelog");
  for (const week of changelogWeeks()) assert.ok(art.includes(weekLabel(week.start)), week.start);
});

test("every family picture is one labelled image with nothing inside it to focus or announce", () => {
  for (const path of FAMILY_PAGES) {
    const art = heroArtFor(path);
    assert.ok(art, path);
    assert.equal((art.match(/class="hero-art/g) || []).length, 1, path);
    assert.match(art, /^<div class="hero-art [^"]+" role="img" aria-label="[^"]{20,}" data-hero-art>/, path);
    assert.doesNotMatch(art, /<figure|<figcaption/, path);
    assert.doesNotMatch(art, /<(a|button|input|select|textarea|pre)\b|tabindex=|role="status"|aria-live/, path);
  }
});

test("pictures marked as examples say so, and real ones name where they come from", () => {
  for (const path of [
    "/shopify-seo-audit",
    "/best-seo-tools-for-agencies",
    "/pricing",
    "/about",
    "/tools/redirect-checker"
  ])
    assert.match(heroArtFor(path), /<p class="art-note">Example/, path);
  assert.match(
    heroArtFor("/security"),
    /<span class="art-tok">max-age=31536000;<\/span> <span class="art-tok">includeSubDomains;<\/span> <span class="art-tok">preload<\/span>/
  );
});

test("a tally picture's rows after the third add up in one more row, so a phone crop matches the total", () => {
  for (const path of ["/glossary", "/changelog", "/issues"]) {
    const art = heroArtFor(path);
    const total = Number(/<p class="art-head"><span>(\d+) /.exec(art)[1]);
    const counts = [
      ...art.matchAll(
        /<li(?: class="is-latest")?><span>[^<]*<\/span><span class="art-map">[^]*?<\/span><b>(\d+)<\/b><\/li>/g
      )
    ].map((match) => Number(match[1]));
    assert.equal(
      counts.reduce((sum, count) => sum + count, 0),
      total,
      path
    );
    const more = /<li class="art-more"><span>\+ (\d+) more \w+ of \w+<\/span><span><\/span><b>(\d+)<\/b><\/li>/.exec(
      art
    );
    if (counts.length > 3) {
      assert.ok(more, path);
      assert.equal(Number(more[1]), counts.length - 3, path);
      assert.equal(counts.slice(0, 3).reduce((sum, count) => sum + count, 0) + Number(more[2]), total, path);
    } else assert.equal(more, null, path);
  }
});

const FOCAL_FIRST = [
  "/blog",
  "/proof",
  "/checks",
  "/methodology",
  "/docs",
  "/seo-myths",
  "/vs",
  "/templates/technical-seo-checklist",
  "/templates/seo-audit-report"
];

test("pages whose own focal block would repeat a picture open with that block instead", () => {
  for (const path of FOCAL_FIRST) assert.equal(heroArtFor(path), "", path);
  assert.match(
    heroArtFor("/issues/missing-title"),
    /Missing or weak title/,
    "an issue page counts the check behind it"
  );
});

test("the picture joins the hero beside its own text and keeps every nested section", () => {
  const html = `<body><main class="hero-light" id="main"><section class="hero enter"><h1>Title</h1><section class="inner">x</section><p class="lead">Lead</p></section><section class="band">Rest</section></main></body>`;
  const out = withHeroArt(html, '<figure class="hero-art">art</figure>');
  assert.match(
    out,
    /<section class="hero enter has-art"><div class="hero-text"><h1>Title<\/h1><section class="inner">x<\/section><p class="lead">Lead<\/p><\/div><figure class="hero-art">art<\/figure><\/section><section class="band">Rest<\/section>/
  );
  const split = html.replace('class="hero enter"', 'class="hero enter hero-split"');
  assert.equal(withHeroArt(split, "<figure>art</figure>"), split);
});

test("a long page marks one band, and only its first match", () => {
  const html = `<main><section class="band">Hero</section><section class="band"><h2>Facts</h2></section><section class="band"><h2>Facts</h2></section></main>`;
  const out = withBand(html, "/press");
  assert.equal((out.match(/data-band="well"/g) || []).length, 1);
  assert.match(out, /<section class="band" data-band="well"><h2>Facts/);
  assert.equal(withBand(html, "/terms"), html);
});

test("closing calls to action take their family's words and form, and leave other pages alone", () => {
  const band = (origin) =>
    `<main><section class="site-cta" data-theme="dark" aria-labelledby="site-cta-title">
        <h2 id="site-cta-title">See what’s wrong with your site.</h2>
        <p>Default.</p>
        <div class="site-cta-actions"><a class="btn btn-primary btn-lg" href="${origin}/check">Check a page <span class="arrow" aria-hidden="true">→</span></a>
          <a class="btn btn-secondary btn-lg" href="${origin}/#get-started">Create an account</a></div>
      </section></main>`;
  const origin = "https://seofixkit.com";
  const tool = withClosing(band(origin), "/tools/meta-tags", origin);
  assert.match(tool, /data-end="form"/);
  assert.match(
    tool,
    /<form class="nl-end-check" action="https:\/\/seofixkit\.com\/check" method="get"><label for="end-check-url">/
  );
  const vs = withClosing(band(origin), "/vs/screaming-frog", origin);
  assert.match(vs, /data-end="navy"/);
  const navyBand = `<main><section class="band" data-band="navy"><h2>Where each tool is stronger</h2></section>${band(origin).slice(6)}`;
  const vsWithBand = withClosing(navyBand, "/vs/screaming-frog", origin);
  assert.match(
    vsWithBand,
    /data-end="split"/,
    "a page with a navy band closes on a plain split row, not a second navy band"
  );
  assert.doesNotMatch(vsWithBand, /data-end="navy"/);
  assert.match(vs, /href="https:\/\/seofixkit\.com\/demo">See a sample report/);
  const shop = withClosing(band(origin), "/shopify-seo-audit", origin);
  assert.match(shop, /Audit your own Shopify store\./);
  const changelog = withClosing(band(origin), "/changelog", origin);
  assert.match(changelog, /data-end="split"[\s\S]*href="https:\/\/seofixkit\.com\/roadmap">See the roadmap/);
  assert.equal(withClosing(band(origin), "/status", origin), band(origin));
  assert.doesNotMatch(
    [tool, shop, changelog].join(""),
    /See what’s wrong with your site/,
    "families no longer share the default closing"
  );
  assert.match(
    closingHtml({ kind: "split" }, { title: "Kept", text: "", primary: { href: "/check", label: "Go" } }, ""),
    />Kept<\/h2>/
  );
});

test("hub pages take the larger headline class and reference pages keep their own", () => {
  const html = '<main tabindex="-1" class="hero-light nl-reading" id="main"></main>';
  assert.match(withPageShape(html, "/templates"), /class="hero-light nl-reading nl-hub"/);
  for (const path of ["/docs", "/glossary", "/docs/first-audit", "/templates/seo-audit-checklist"])
    assert.doesNotMatch(withPageShape(html, path), /nl-hub/, path);
});

const REFERENCE_PAGES = ["/agent-skills", "/ai-prompts"];

test("reference pages each open with one labelled picture and nothing inside it to focus", () => {
  for (const path of REFERENCE_PAGES) {
    const art = heroArtFor(path);
    assert.equal((art.match(/class="hero-art /g) || []).length, 1, path);
    assert.match(art, /^<div class="hero-art [^"]+" role="img" aria-label="[^"]{40,}" data-hero-art>/, path);
    assert.doesNotMatch(art, /<figure\b/, path);
    assert.doesNotMatch(art, /<(a|button|input|select|textarea|pre)\b|tabindex=|role="status"|aria-live/, path);
  }
  assert.match(heroArtFor("/ai-prompts"), /<p class="art-note">Example/);
});

test("the agent skills tally shows one square per skill and the real skill count", () => {
  const art = heroArtFor("/agent-skills");
  assert.equal((art.match(/<i><\/i>/g) || []).length, AGENT_SKILLS.length);
  assert.match(art, new RegExp(`${AGENT_SKILLS.length} skills`));
  assert.doesNotMatch(art, /npx skills add/, "the install line is the block right under the hero");
});

test("comparison pages and the agency tools list carry one primary check action in the hero, and other pages none", () => {
  const html = (actions = "") =>
    `<main id="main"><section class="hero enter"><h1>T</h1><p class="lead">L</p>${actions}</section><section class="band">B</section></main>`;
  for (const path of ["/vs", "/vs/screaming-frog", "/best-seo-tools-for-agencies"]) {
    const out = withHeroActions(html(), path, "https://seofixkit.com");
    assert.match(
      out,
      /<p class="lead">L<\/p><div class="hero-actions"><a class="btn btn-primary" href="https:\/\/seofixkit\.com\/check">Check a page free <span class="arrow" aria-hidden="true">→<\/span><\/a><a class="btn btn-secondary" href="https:\/\/seofixkit\.com\/demo">See a sample report<\/a><\/div><\/section>/,
      path
    );
    assert.equal((out.match(/btn-primary/g) || []).length, 1, path);
  }
  const existing = html('<div class="hero-actions"><a class="btn btn-primary" href="/check">Go</a></div>');
  assert.equal(withHeroActions(existing, "/vs"), existing);
  for (const path of ["/issues", "/shopify-seo-audit", "/pricing"])
    assert.equal(withHeroActions(html(), path), html(), path);
});

test("live tools put their form first on narrow screens, and pricing its plans", () => {
  const html = '<main tabindex="-1" class="hero-light" id="main"></main>';
  for (const tool of FREE_TOOLS.filter((item) => item.live))
    assert.match(withHubClass(html, `/tools/${tool.slug}`), /class="hero-light nl-form-first"/, tool.slug);
  assert.doesNotMatch(withHubClass(html, "/tools/meta-tags"), /nl-form-first/);
  assert.match(withHubClass(html, "/pricing"), /class="hero-light nl-plans-first"/);
});

test("generator tools, docs articles, legal pages, status, roadmap, demo and support stay without a picture", () => {
  const generators = FREE_TOOLS.filter((tool) => !tool.live).map((tool) => `/tools/${tool.slug}`);
  assert.ok(generators.length >= 10);
  for (const path of [
    ...generators,
    "/docs/first-audit",
    "/docs/crawler",
    "/privacy",
    "/terms",
    "/dpa",
    "/status",
    "/roadmap",
    "/demo",
    "/support",
    "/agencies",
    ...FOCAL_FIRST
  ])
    assert.equal(heroArtFor(path), "", path);
});

test("use-case heroes take the colour field and the wide picture, reference heroes the compact one", () => {
  const html = '<main id="main"><section class="hero enter has-art"><div class="hero-text"></div></section></main>';
  for (const path of ["/shopify-seo-audit", "/rendered-vs-static-seo-audit", "/ai-answer-readiness"])
    assert.match(
      withHeroScale(html, path),
      /<section class="hero enter has-art" data-hero-field="green" data-art-size="wide">/,
      path
    );
  for (const path of REFERENCE_PAGES)
    assert.match(withHeroScale(html, path), /<section class="hero enter has-art" data-art-size="compact">/, path);
  for (const path of ["/vs/screaming-frog", "/pricing", "/issues"]) assert.equal(withHeroScale(html, path), html, path);
  const bare = '<main id="main"><section class="hero enter"><h1>T</h1></section></main>';
  assert.equal(withHeroScale(bare, "/shopify-seo-audit"), bare);
});

test("a tally's extra row names the rows it folds and what they count, so it never reads as one item", () => {
  for (const [path, words] of [
    ["/glossary", /\+ \d+ more groups? of terms/],
    ["/changelog", /\+ \d+ more weeks? of changes/],
    ["/issues", /\+ \d+ more areas? of guides/]
  ]) {
    const more = /<li class="art-more"><span>([^<]+)<\/span>/.exec(heroArtFor(path));
    assert.ok(more, path);
    assert.match(more[1], words, path);
  }
});

test("a crawl map legend counts one warning in the singular", () => {
  const legend = /<p class="art-legend">([^]*?)<\/p>/.exec(heroArtFor("/rendered-vs-static-seo-audit"))[1];
  assert.match(legend, /<\/i>1 warning</);
  assert.doesNotMatch(heroArtFor("/rendered-vs-static-seo-audit"), /\b1 warnings\b/);
  for (const path of [
    "/shopify-seo-audit",
    "/wordpress-seo-audit",
    "/ai-answer-readiness",
    "/best-seo-tools-for-agencies"
  ])
    assert.doesNotMatch(heroArtFor(path), /\b1 warnings\b/, path);
});

test("an issue picture names each check in plain words, without the audit group's prefix", () => {
  for (const entry of ISSUE_LIBRARY) {
    const art = heroArtFor(`/issues/${entry.slug}`);
    assert.doesNotMatch(art, /<strong>(AI Answer Readiness|Accessibility|Lighthouse Agentic Browsing): /, entry.slug);
  }
  assert.match(heroArtFor("/issues/llms-txt"), /<strong>Optional llms\.txt is not reachable<\/strong>/);
});
