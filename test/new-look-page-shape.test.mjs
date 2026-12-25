import assert from "node:assert/strict";
import test from "node:test";
import {
  EXAMPLE_SITE,
  catalogueAreas,
  changelogWeeks,
  heroArtFor,
  mythSwaps,
  squareCounts
} from "../worker/lib/new-look-art.js";
import {
  closingHtml,
  withBand,
  withClosing,
  withHeroArt,
  withHeroScale,
  withPageShape
} from "../worker/lib/new-look-shape.js";
import { CHANGELOG } from "../shared/acquisition-pages.js";
import { CHECK_CATALOGUE, checkCatalogueSummary } from "../shared/check-catalogue.js";
import { AGENT_SKILLS } from "../shared/agent-skills.js";
import { SEO_MYTHS } from "../shared/seo-myths.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";

const FAMILY_PAGES = [
  "/tools",
  "/tools/redirect-checker",
  "/issues",
  "/issues/broken-links",
  "/glossary",
  "/glossary/canonical-tag",
  "/vs",
  "/vs/screaming-frog",
  "/shopify-seo-audit",
  "/integrations",
  "/integrations/microsoft-clarity",
  "/templates",
  "/templates/technical-seo-checklist",
  "/docs",
  "/blog",
  "/changelog",
  "/about",
  "/press",
  "/security",
  "/accessibility",
  "/pricing",
  "/proof"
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
  const map = heroArtFor("/shopify-seo-audit");
  assert.equal((map.match(/<i class="sq-bad"><\/i>/g) || []).length, counts.bad + 1);
  assert.match(map, new RegExp(`${counts.bad} losing points.*${counts.warn} warnings.*${counts.fine} fine`));
  assert.match(heroArtFor("/vs"), new RegExp(`${EXAMPLE_SITE.score} → ${after}`));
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
  for (const path of ["/issues", "/vs", "/shopify-seo-audit", "/pricing", "/about", "/tools/redirect-checker"])
    assert.match(heroArtFor(path), /<p class="art-note">Example/, path);
  assert.match(heroArtFor("/proof"), /Real audits from the case study/);
  assert.match(
    heroArtFor("/security"),
    /<span class="art-tok">max-age=31536000;<\/span> <span class="art-tok">includeSubDomains;<\/span> <span class="art-tok">preload<\/span>/
  );
});

test("a tally picture's rows after the third add up in one more row, so a phone crop matches the total", () => {
  for (const path of ["/glossary", "/changelog"]) {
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
    const more = /<li class="art-more"><span>\+ (\d+) more<\/span><span><\/span><b>(\d+)<\/b><\/li>/.exec(art);
    if (counts.length > 3) {
      assert.ok(more, path);
      assert.equal(Number(more[1]), counts.length - 3, path);
      assert.equal(counts.slice(0, 3).reduce((sum, count) => sum + count, 0) + Number(more[2]), total, path);
    } else assert.equal(more, null, path);
  }
});

test("the blog opens with its newest guide as its picture", () => {
  const art = heroArtFor("/blog");
  assert.match(art, /aria-label="The newest guide, /);
  assert.match(art, /<p class="art-title">[^<]+<\/p>/);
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

const REFERENCE_PAGES = ["/methodology", "/seo-myths", "/agent-skills", "/ai-prompts", "/checks"];

test("reference pages each open with one labelled picture and nothing inside it to focus", () => {
  for (const path of REFERENCE_PAGES) {
    const art = heroArtFor(path);
    assert.equal((art.match(/class="hero-art /g) || []).length, 1, path);
    assert.match(art, /^<div class="hero-art [^"]+" role="img" aria-label="[^"]{40,}" data-hero-art>/, path);
    assert.doesNotMatch(art, /<figure\b/, path);
    assert.doesNotMatch(art, /<(a|button|input|select|textarea|pre)\b|tabindex=|role="status"|aria-live/, path);
  }
  assert.match(heroArtFor("/methodology"), /<p class="art-note">Example/);
  assert.match(heroArtFor("/ai-prompts"), /<p class="art-note">Example/);
});

test("the audit loop's rerun map turns exactly the losing and warning pages green, and the score adds up", () => {
  const art = heroArtFor("/methodology");
  const counts = squareCounts(EXAMPLE_SITE.pages);
  const after = EXAMPLE_SITE.score + EXAMPLE_SITE.problems.reduce((sum, problem) => sum + problem.points, 0);
  const rerun = art.slice(art.indexOf("art-loop-rerun"));
  assert.equal((rerun.match(/<i class="sq-fixed"><\/i>/g) || []).length, counts.bad + counts.warn + 1);
  assert.match(rerun, new RegExp(`${counts.bad + counts.warn} fixed.*${counts.fine} fine`));
  assert.match(art, new RegExp(`${EXAMPLE_SITE.problems.length} problems kept`));
  assert.match(art, new RegExp(`${EXAMPLE_SITE.score} → ${after}`));
});

test("the check catalogue picture adds up by severity and by area to the real count", () => {
  const summary = checkCatalogueSummary();
  const rows = catalogueAreas(summary);
  assert.equal(
    rows.reduce((sum, row) => sum + row.count, 0),
    summary.total
  );
  assert.equal(summary.critical + summary.warning + summary.notice, summary.total);
  const art = heroArtFor("/checks");
  assert.match(art, new RegExp(`<span>${summary.total} checks</span>`));
  assert.match(art, new RegExp(`${summary.critical} critical.*${summary.warning} warnings.*${summary.notice} notices`));
  assert.equal(rows.filter((row) => row.rest).length, 1);
});

test("myths in the picture each name a real check that the myth's own section lists instead", () => {
  const swaps = mythSwaps();
  assert.ok(swaps.length >= 3);
  for (const swap of swaps) {
    assert.ok(
      CHECK_CATALOGUE.some((check) => check.title === swap.title),
      swap.title
    );
    assert.ok(
      SEO_MYTHS.some((myth) => myth.checks.includes(swap.title)),
      swap.title
    );
    assert.ok(heroArtFor("/seo-myths").includes(swap.title.replace(/'/g, "&#39;")), swap.title);
  }
});

test("the agent skills tally shows one square per skill and the real skill count", () => {
  const art = heroArtFor("/agent-skills");
  assert.equal((art.match(/<i><\/i>/g) || []).length, AGENT_SKILLS.length);
  assert.match(art, new RegExp(`${AGENT_SKILLS.length} skills`));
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
    "/agencies"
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
