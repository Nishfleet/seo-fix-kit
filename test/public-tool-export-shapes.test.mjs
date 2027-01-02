import assert from "node:assert/strict";
import { test } from "node:test";
import { disavow, hreflang, llmsTxt, robotsTxt, schemaMarkup, sitemapXml } from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const PAGES = ["https://a.example/one", "https://a.example/two"];

const LISTS = [
  {
    name: "sitemap URLs",
    run: (urls) => sitemapXml({ urls }),
    headers: ["URL", "Top pages", "Address", "loc"],
    data: [[PAGES[0]], [PAGES[1]]]
  },
  {
    name: "disavow",
    run: (entries) => disavow({ entries }),
    headers: ["Referring page URL", "Linking page", "Source url", "Domain"],
    data: [["https://spam.example/p"], ["https://bad.example/x"]],
    trailing: [["Target URL", "https://mine.example/"]]
  },
  {
    name: "disavowed domains",
    run: (entries) => disavow({ entries }),
    headers: ["Domain", "Top linking sites"],
    data: [["spam.example"], ["bad.example"]]
  },
  {
    name: "profile links",
    run: (sameAs) => schemaMarkup({ schemaType: "Organization", name: "A", url: "https://a.example/", sameAs }),
    headers: ["Profile URL", "URL", "Link"],
    data: [["https://social.example/a"], ["https://wiki.example/b"]]
  },
  {
    name: "sitemap addresses in robots.txt",
    run: (sitemaps) => robotsTxt({ sitemaps }),
    headers: ["Sitemap URL", "URL", "Address"],
    data: [["https://a.example/sitemap.xml"], ["https://a.example/news.xml"]]
  },
  {
    name: "robots.txt paths",
    run: (disallow) => robotsTxt({ disallow }),
    headers: ["Path", "URL path", "URL"],
    data: [["/cart"], ["/account"]]
  },
  {
    name: "crawlers to block",
    run: (customBlocked) => robotsTxt({ customBlocked }),
    headers: ["Bot", "User-agent", "Crawler name"],
    data: [["BazBot"], ["QuxBot"]]
  },
  {
    name: "redirects",
    chosenOnly: true,
    run: (rules) => redirects({ rules }),
    headers: [
      ["Address", "Redirect URL"],
      ["From", "To"],
      ["source", "target"],
      ["Old URL", "New URL"]
    ],
    data: [
      ["/old", "/new"],
      ["/from", "/to"]
    ]
  },
  {
    name: "redirects with a status",
    chosenOnly: true,
    clean: "/old /new 302\n/from /to 308",
    run: (rules) => redirects({ rules }),
    headers: [
      ["Address", "Status Code", "Redirect URL"],
      ["source", "code", "target"]
    ],
    data: [
      ["/old", "302", "/new"],
      ["/from", "308", "/to"]
    ]
  },
  {
    name: "hreflang",
    run: (entries) => hreflang({ entries }),
    headers: [
      ["Language", "URL"],
      ["hreflang", "href"],
      ["Locale", "Address"]
    ],
    data: [
      ["en", PAGES[0]],
      ["fr", PAGES[1]]
    ]
  },
  {
    name: "breadcrumbs",
    run: (breadcrumbs) => schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs }),
    headers: [
      ["Name", "URL"],
      ["Title", "Address"]
    ],
    data: [
      ["Home", PAGES[0]],
      ["Shoes, boots", PAGES[1]]
    ]
  },
  {
    name: "llms.txt links",
    chosenOnly: true,
    run: (links) => llmsTxt({ siteName: "A", summary: "A site.", links }),
    headers: [
      ["Title", "URL", "Note"],
      ["Title 1", "Address", "Meta Description 1"]
    ],
    data: [
      ["Docs", PAGES[0], "All of them"],
      ["Blog", PAGES[1], "News"]
    ]
  },
  {
    name: "FAQ",
    run: (faq) => schemaMarkup({ schemaType: "FAQPage", faq }),
    headers: [["Question", "Answer"]],
    data: [
      ["Do you ship?", "Yes, worldwide."],
      ["Do you fit?", "Yes."]
    ],
    headedOnly: true
  }
];

const quoted = (cell) => `"${cell.replace(/"/g, '""')}"`;
const comma = (table) =>
  table.map((row) => row.map((cell) => (cell.includes(",") ? quoted(cell) : cell)).join(",")).join("\n");
const tab = (table) => table.map((row) => row.join("\t")).join("\n");

const EXPORTS = [
  {
    shape: "Search Console",
    write: comma,
    after: [
      ["Clicks", "12"],
      ["Impressions", "3,400"],
      ["CTR", "2.5%"],
      ["Position", "4.1"]
    ]
  },
  {
    shape: "Screaming Frog",
    write: (table) => table.map((row) => row.map(quoted).join(",")).join("\n"),
    after: [
      ["Content Type", "text/html; charset=utf-8"],
      ["Status", "OK"],
      ["Indexability", "Indexable"]
    ]
  },
  {
    shape: "Ahrefs",
    write: (table) => `\uFEFF${tab(table.map((row) => row.map(quoted)))}`,
    before: [
      ["#", "7"],
      ["Domain rating", "71"]
    ],
    after: [["Traffic", "1200"]]
  },
  {
    shape: "Semrush",
    write: comma,
    before: [["Page ascore", "33"]],
    after: [
      ["Nofollow", "false"],
      ["First seen", "2026-01-02"]
    ]
  },
  { shape: "spreadsheet tab paste", write: tab, after: [["Owner", "Sam Rivera"]] },
  {
    shape: "markdown table",
    write: ([header, ...data]) =>
      [header, header.map(() => "---"), ...data].map((row) => `| ${row.join(" | ")} |`).join("\n"),
    after: [["Clicks", "918"]]
  },
  {
    shape: "tab list with extra columns and no header",
    write: tab,
    headerless: true,
    after: [
      ["", "200"],
      ["", "2026-01-02"]
    ]
  },
  {
    shape: "comma list with extra columns and no header",
    write: comma,
    headerless: true,
    after: [
      ["", "0.5"],
      ["", "2026-01-02"]
    ]
  }
];

for (const list of LISTS)
  test(`common export shapes are read as ${list.name}`, () => {
    const expected = list.run(list.clean ?? list.data.map((row) => row.join(" | ")).join("\n"));
    assert.match(renderOutput(expected), /data-copy>/);
    for (const { shape, write, before = [], after = [], headerless } of EXPORTS) {
      if (headerless && (list.headedOnly || list.chosenOnly)) continue;
      for (const names of list.headers) {
        const extra = [...before, ...after, ...(headerless ? [] : (list.trailing ?? []))];
        const table = [
          [...before.map(([name]) => name), ...[names].flat(), ...extra.slice(before.length).map(([name]) => name)],
          ...list.data.map((row) => [
            ...before.map(([, value]) => value),
            ...row,
            ...extra.slice(before.length).map(([, value]) => value)
          ])
        ];
        const typed = write(headerless ? table.slice(1) : table);
        const result = list.run(typed);
        const where = `${shape}, ${names}: ${typed}`;
        assert.equal(result.code, expected.code, where);
        assert.deepEqual(
          result.notes.filter((note) => note.level === "error"),
          [],
          where
        );
        assert.ok(
          result.notes.some((note) => /^Left out of your paste:/.test(note.text)),
          where
        );
      }
    }
  });

test("columns that cannot be told apart wait for a choice, never written as one value", () => {
  for (const [run, typed] of [
    [(urls) => sitemapXml({ urls }), `${PAGES[0]}\t${PAGES[1]}\n${PAGES[1]}\t${PAGES[0]}`],
    [(entries) => disavow({ entries }), "Company,Score\nAcme,1\nBolt,2"],
    [(urls) => sitemapXml({ urls }), "Name,Score\nAcme,1\nBolt,2"]
  ]) {
    const result = run(typed);
    assert.ok(result.pending, typed);
    assert.equal(result.code, "", typed);
  }
});

test("an address followed by a comma and more text is never marked ready", () => {
  for (const urls of [`${PAGES[0]},spam\n${PAGES[1]},spam`, `${PAGES[0]},3\n${PAGES[1]},1`, `${PAGES[0]},2026-01-02`])
    for (const result of [sitemapXml({ urls }), disavow({ entries: urls })])
      assert.doesNotMatch(renderOutput(result), />Ready to use</, urls);
});

test("a single column keeps its values and drops its export header", () => {
  const expected = sitemapXml({ urls: PAGES.join("\n") }).code;
  for (const header of ["URL", "Top pages", "Address", "loc", "Referring page URL"])
    assert.equal(sitemapXml({ urls: [header, ...PAGES].join("\n") }).code, expected, header);
});

test("columns are read in either order", () => {
  for (const rules of ["New URL,Old URL\n/new,/old", "To,From\n/new,/old"])
    assert.match(redirects({ rules }).code, /RewriteRule \^old\$ \/new /, rules);
});

test("a line is a header only when a whole column name matches, and a file with no URL cannot be used", () => {
  for (const urls of ["not-a-url\nalso wrong", "my homepage\nalso wrong", "see the link\nalso wrong"]) {
    const result = sitemapXml({ urls });
    assert.ok(
      result.notes.some((note) => note.text.startsWith("2 lines skipped.")),
      urls
    );
    assert.match(renderOutput(result), /data-copy disabled>/, urls);
    assert.match(renderOutput(result), /data-download="sitemap\.xml" disabled>/, urls);
  }
  for (const urls of ["URL", "URL\nalso wrong"])
    assert.match(renderOutput(sitemapXml({ urls })), /data-copy disabled>/, urls);
});
