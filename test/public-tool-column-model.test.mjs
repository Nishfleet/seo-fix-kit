import assert from "node:assert/strict";
import { test } from "node:test";
import { disavow, hreflang, llmsTxt, robotsTxt, schemaMarkup, sitemapXml } from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const status = (result) => /tool-status[^>]*>([^<]*)</.exec(renderOutput(result))[1];
const texts = (result) => result.notes.map((note) => note.text).join("\n");
const A = "https://a.example";

const TOOLS = [
  {
    name: "sitemap URLs",
    field: "urls",
    run: (values) => sitemapXml(values),
    header: "Zorb,URL",
    data: [`1,${A}/one`, `2,${A}/two`],
    plain: `${A}/one\n${A}/two`,
    picks: [1]
  },
  {
    name: "disavowed links",
    field: "entries",
    run: (values) => disavow(values),
    header: "Referring page URL,Links / page",
    data: ["https://spam.example/p,3", "https://bad.example/x,1"],
    plain: "https://spam.example/p\nhttps://bad.example/x",
    picks: [0]
  },
  {
    name: "profile links",
    field: "sameAs",
    run: (values) => schemaMarkup({ schemaType: "Organization", name: "A", url: `${A}/`, ...values }),
    header: "Network,Profile URL",
    data: ["One,https://social.example/a", "Two,https://wiki.example/b"],
    plain: "https://social.example/a\nhttps://wiki.example/b",
    picks: [1]
  },
  {
    name: "robots.txt paths to block",
    field: "disallow",
    run: (values) => robotsTxt(values),
    header: "URL,Crawls/day",
    data: ["/cart,3", "/account,9"],
    plain: "/cart\n/account",
    picks: [0]
  },
  {
    name: "robots.txt exceptions",
    field: "allow",
    run: (values) => robotsTxt(values),
    header: "Folder\tOwner",
    data: ["/cart/help\tSam", "/account/help\tKim"],
    plain: "/cart/help\n/account/help",
    picks: [0]
  },
  {
    name: "crawlers to block",
    field: "customBlocked",
    run: (values) => robotsTxt(values),
    header: "Bot,Visits",
    data: ["BazBot,10", "QuxBot,4"],
    plain: "BazBot\nQuxBot",
    picks: [0]
  },
  {
    name: "sitemap addresses in robots.txt",
    field: "sitemaps",
    run: (values) => robotsTxt(values),
    header: "Sitemap URL,Submitted",
    data: [`${A}/sitemap.xml,2026-01-02`, `${A}/news.xml,2026-01-03`],
    plain: `${A}/sitemap.xml\n${A}/news.xml`,
    picks: [0]
  },
  {
    name: "redirects",
    field: "rules",
    run: (values) => redirects(values),
    header: "source,target,regex,code,type,hits,title,status",
    data: ["/old,/new,0,301,url,4,,enabled", "/from,/to,0,302,url,1,,enabled"],
    plain: "/old /new 301\n/from /to 302",
    picks: [0, 1, 3]
  },
  {
    name: "hreflang",
    field: "entries",
    run: (values) => hreflang(values),
    header: "Language/Region,URL",
    data: [`en,${A}/`, `fr,${A}/fr`],
    plain: `en | ${A}/\nfr | ${A}/fr`,
    picks: [0, 1]
  },
  {
    name: "breadcrumbs",
    field: "breadcrumbs",
    run: (values) => schemaMarkup({ schemaType: "BreadcrumbList", ...values }),
    header: "Name,URL,Views/month",
    data: [`Home,${A}/,5`, `Shoes,${A}/s,2`],
    plain: `Home | ${A}/\nShoes | ${A}/s`,
    picks: [0, 1]
  },
  {
    name: "llms.txt links",
    field: "links",
    run: (values) => llmsTxt({ siteName: "A", summary: "A site.", ...values }),
    header: "Title,URL,Views/month",
    data: [`Docs,${A}/docs,5`, `Blog,${A}/blog,2`],
    plain: `Docs | ${A}/docs\nBlog | ${A}/blog`,
    picks: [0, 1, -1]
  },
  {
    name: "FAQ",
    field: "faq",
    run: (values) => schemaMarkup({ schemaType: "FAQPage", ...values }),
    header: "Question,Answer,Owner",
    data: ["Do you ship?,Yes.,Sam", "Do you fit?,Yes we do.,Kim"],
    plain: "Do you ship? | Yes.\nDo you fit? | Yes we do.",
    picks: [0, 1]
  }
];

for (const tool of TOOLS) {
  const typed = [tool.header, ...tool.data].join("\n");
  test(`a pasted table of ${tool.name} is matched by its headings and writes no heading row`, () => {
    const result = tool.run({ [tool.field]: typed });
    const [table] = result.tables;
    assert.equal(table.field, tool.field);
    assert.equal(table.heading, true);
    assert.deepEqual(table.picks, tool.picks);
    assert.equal(result.code, tool.run({ [tool.field]: tool.plain }).code);
    assert.match(texts(result), /Left out of your paste|^/);
  });

  test(`the person's column choice for ${tool.name} is used, and a missing one writes nothing`, () => {
    const { sig, picks } = tool.run({ [tool.field]: typed }).tables[0];
    const none = tool.run({
      [tool.field]: typed,
      columns: { [tool.field]: { sig, heading: true, picks: picks.map(() => -1) } }
    });
    assert.ok(none.pending);
    assert.equal(none.code, "");
    assert.equal(status(none), "Choose your columns");
    const kept = tool.run({ [tool.field]: typed, columns: { [tool.field]: { sig, heading: true, picks } } });
    assert.equal(kept.code, tool.run({ [tool.field]: typed }).code);
    const stale = tool.run({
      [tool.field]: typed,
      columns: { [tool.field]: { sig: "other", heading: false, picks: picks.map(() => -1) } }
    });
    assert.equal(stale.code, kept.code);
  });

  test(`a plain list of ${tool.name} shows no column choice`, () => {
    assert.equal(tool.run({ [tool.field]: tool.plain }).tables, undefined);
  });
}

test("unknown headings with nothing obvious in the columns write nothing until chosen", () => {
  const typed = "Alpha,Beta\n/old,/new\n/gone,/here";
  const waiting = redirects({ rules: typed });
  assert.ok(waiting.pending);
  assert.equal(waiting.code, "");
  const { sig } = waiting.tables[0];
  const chosen = redirects({ rules: typed, columns: { rules: { sig, heading: true, picks: [0, 1, -1] } } });
  assert.equal(chosen.code, "RewriteEngine On\nRewriteRule ^old$ /new [R=301,L]\nRewriteRule ^gone$ /here [R=301,L]");
});

test("unticking the heading box reads the first row as data", () => {
  const typed = "From,To\n/old,/new";
  const { sig } = redirects({ rules: typed }).tables[0];
  const result = redirects({ rules: typed, columns: { rules: { sig, heading: false, picks: [0, 1, -1] } } });
  assert.match(result.code, /\^From\$ \/To[\s\S]*\^old\$ \/new/);
});

test("plugin and crawler redirect exports are converted, with a slash added to slugs", () => {
  const wanted = "RewriteEngine On\nRewriteRule ^old-page$ /new-page [R=301,L]";
  for (const typed of [
    "Origin,Target,Type,Format\nold-page,new-page,301,plain",
    "id,source,matching,destination,type\n1,old-page,exact,new-page,301",
    "Source,Destination,Type\n/old-page,/new-page,301",
    "Chain Type,Number of Redirects,Number of Redirects/Canonicals,Address,Final Address\nHTTP Redirect,1,1,https://a.example/old-page,/new-page",
    "Chain Type,Source,Link Type,Anchor Text,Address 1,Status Code 1,Redirect URL 1,Final Address\nHTTP Redirect,https://a.example/blog,Hyperlink,x,https://a.example/old-page,301,/mid,/new-page"
  ])
    assert.equal(redirects({ rules: typed }).code, wanted, typed);
});

test("a typed redirect without a leading slash says so", () => {
  assert.match(texts(redirects({ rules: "old-page /new" })), /“old-page” has no leading \/\. Write \/old-page\./);
});

test("a list of links asks for the old address instead of using the linking page", () => {
  const result = redirects({
    rules: "Type,Source,Destination,Alt Text,Status Code\nHyperlink,https://a.example/,https://a.example/old,,301"
  });
  assert.ok(result.pending);
  assert.equal(result.code, "");
  assert.deepEqual(result.tables[0].picks, [-1, 2, 4]);
});

test("a home page redirect needs a slash that was written", () => {
  for (const typed of [
    "From,To\nhttps://a.example/,https://a.example/new",
    "From,To\nhttps://a.example,/new",
    "https://a.example\t/new",
    "From,To\n,/new"
  ]) {
    const result = redirects({ rules: typed });
    assert.doesNotMatch(result.code, /RewriteRule/, typed);
    assert.equal(status(result).endsWith("to fix"), true, typed);
  }
  assert.match(redirects({ rules: "From,To\n/,/home" }).code, /RewriteRule \^\$ \/home/);
});

test("rows that cannot be used are counted and named, never dropped in silence", () => {
  const result = sitemapXml({ urls: `URL,Name\n${A}/one,a\n,b\n${A}/two,c,extra` });
  assert.match(texts(result), /1 row with an empty cell in a column you need left out, such as “b”/);
  assert.match(texts(result), /1 row with more cells than the first row left out/);
  assert.match(texts(result), /Left out of your paste: Name\./);
});

test("a crawl export keeps only pages that answer 200 and can be indexed", () => {
  const result = sitemapXml({
    urls: `Address,Status Code,Indexability\n${A}/ok,200,Indexable\n${A}/gone,404,Non-Indexable\n${A}/moved,301,Non-Indexable\n${A}/hidden,200,Non-Indexable`
  });
  assert.deepEqual(result.code.match(/<loc>.*<\/loc>/g), [`<loc>${A}/ok</loc>`]);
  assert.match(texts(result), /3 rows left out for a Status Code other than 200 or being Non-Indexable/);
});

test("every numbered hreflang pair of a crawler export is written, and several pages are refused", () => {
  const header = "Address,Title 1,HTML hreflang 1,HTML hreflang 1 URL,HTML hreflang 2,HTML hreflang 2 URL";
  const row = (page) => `${A}/${page},Home,en,${A}/${page},fr,${A}/fr/${page}`;
  const one = hreflang({ entries: `${header}\n${row("a")}` });
  assert.match(one.code, /hreflang="en"[\s\S]*hreflang="fr"/);
  const two = hreflang({ entries: `${header}\n${row("a")}\n${row("b")}` });
  assert.equal(two.code, "");
  assert.match(texts(two), /several pages/);
});

test("an error is counted in the status even when nothing else was entered", () => {
  const result = redirects({ rules: "From,To\n,/new" });
  assert.equal(status(result), "1 thing to fix");
});

test("an unrecognised heading row is left out when the rows below are clearly data", () => {
  const faq = schemaMarkup({
    schemaType: "FAQPage",
    faq: "Query\tReply\nDo you ship abroad?\tYes.\nCan I return it?\tWithin 30 days."
  });
  assert.doesNotMatch(faq.code, /Query|Reply/);
  assert.match(faq.code, /Do you ship abroad\?/);
  const crumbs = schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: `Step,Where\nStart,${A}/\nShoes,${A}/s` });
  assert.doesNotMatch(crumbs.code, /Step|Where/);
  assert.doesNotMatch(texts(crumbs), /needs a URL/);
});

test("a first row of data is still written", () => {
  const faq = schemaMarkup({ schemaType: "FAQPage", faq: "Do you ship abroad?\tYes.\nCan I return it?\tSure." });
  assert.match(faq.code, /Do you ship abroad\?/);
});
