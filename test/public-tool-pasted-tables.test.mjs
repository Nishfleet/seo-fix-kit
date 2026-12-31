import assert from "node:assert/strict";
import { test } from "node:test";
import {
  disavow,
  hreflang,
  llmsTxt,
  redirects,
  robotsTxt,
  schemaMarkup,
  sitemapXml
} from "../shared/free-tools/generators.js";

const address = (path) => ({ values: [`https://a.example/${path}-one`, `https://a.example/${path}-two`] });
const role = (names, values, more) => ({ names, values, ...more });

const TOOLS = [
  {
    name: "sitemap URLs",
    run: (urls) => sitemapXml({ urls }),
    roles: [role(["URL", "Address", "loc"], address("page").values)]
  },
  {
    name: "disavow",
    run: (entries) => disavow({ entries }),
    roles: [role(["Referring page URL", "Domain"], ["spam.example", "bad.example"])]
  },
  {
    name: "profile links",
    run: (sameAs) => schemaMarkup({ schemaType: "Organization", name: "A", url: "https://a.example/", sameAs }),
    roles: [role(["Profile URL", "Link"], address("profile").values)]
  },
  {
    name: "sitemap addresses in robots.txt",
    run: (sitemaps) => robotsTxt({ sitemaps }),
    roles: [role(["Sitemap URL", "URL"], address("sitemap").values)]
  },
  {
    name: "robots.txt paths",
    run: (disallow) => robotsTxt({ disallow }),
    roles: [role(["Path", "URL path", "Folder"], ["/cart", "/account"])],
    takesAddresses: true
  },
  {
    name: "crawlers to block",
    run: (customBlocked) => robotsTxt({ customBlocked }),
    roles: [role(["Bot", "User-agent", "Crawler name"], ["BazBot", "QuxBot"])],
    anyName: true
  },
  {
    name: "redirects",
    run: (rules) => redirects({ rules }),
    roles: [
      role(["Old URL", "Address", "From", "Broken URL", "Old Slug"], ["/old", "/gone"]),
      role(["New URL", "Redirect URL", "To", "Final Address", "Replacement URL"], ["/new", "/here"])
    ]
  },
  {
    name: "hreflang",
    run: (entries) => hreflang({ entries }),
    roles: [
      role(["hreflang", "Language", "Locale"], ["en", "fr"]),
      role(["URL", "Alternate URL", "Hreflang URL", "href"], address("lang").values)
    ]
  },
  {
    name: "breadcrumbs",
    run: (breadcrumbs) => schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs }),
    roles: [role(["Name", "Title"], ["Start", "Shoes"]), role(["URL", "Address"], address("crumb").values)]
  },
  {
    name: "llms.txt links",
    run: (links) => llmsTxt({ siteName: "A", summary: "A site.", links }),
    roles: [
      role(["Title", "Page", "Heading"], ["Docs home", "Blog home"], { optional: true }),
      role(["URL", "Address"], address("doc").values),
      role(["Note", "Description", "About"], ["All of them", "Latest news"], { optional: true })
    ]
  },
  {
    name: "FAQ",
    run: (faq) => schemaMarkup({ schemaType: "FAQPage", faq }),
    roles: [
      role(["Question", "Questions"], ["Do you ship?", "Do you fit?"]),
      role(["Answer", "Answers"], ["Yes we ship.", "Yes we fit."])
    ],
    headedOnly: true
  }
];

const EXTRAS = [
  [],
  [{ name: "Zorb score", values: ["41", "57"] }],
  [{ name: "Wibble", values: ["Acme Corp", "Bolt Inc"] }],
  [{ name: "Quux", values: ["https://other.example/x", "https://other.example/y"] }]
];
const REDIRECT_EXTRAS = [[{ name: "Source", values: ["https://a.example/", "https://a.example/blog"] }]];
const UNKNOWN = ["Alpha", "Beta", "Gamma"];

const quoted = (cell) => `"${cell.replace(/"/g, '""')}"`;
const DELIMITERS = {
  comma: (table) => table.map((row) => row.join(",")).join("\n"),
  quoted: (table) => table.map((row) => row.map(quoted).join(",")).join("\n"),
  tab: (table) => table.map((row) => row.join("\t")).join("\n"),
  markdown: ([header, ...data]) =>
    [header, header.map(() => "---"), ...data].map((row) => `| ${row.join(" | ")} |`).join("\n")
};

const orders = (list) =>
  list.length < 2
    ? [list]
    : list.flatMap((item, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [item, ...rest]));
const subsets = (list) => list.reduce((all, item) => [...all, ...all.map((some) => [...some, item])], [[]]);

function referenceCodes(tool) {
  const optional = tool.roles.filter((r) => r.optional);
  return subsets(optional).map((dropped) => {
    const kept = tool.roles.filter((r) => !dropped.includes(r));
    const typed = tool.roles[0].values.map((_, row) => kept.map((r) => r.values[row]).join(" | ")).join("\n");
    return { dropped, code: tool.run(typed).code };
  });
}

function check(tool, references, typed, columns) {
  const result = tool.run(typed);
  const where = `${tool.name}: ${JSON.stringify(typed)}`;
  const texts = result.notes.map((note) => note.text).join("\n");
  assert.doesNotMatch(result.code, /RewriteRule \^\$/, `home page rule, ${where}`);
  const match = references.find((reference) => reference.code === result.code);
  if (!match) {
    assert.ok(result.code === "" || result.code === tool.run("").code, `unexpected output, ${where}\n${result.code}`);
    assert.ok(
      result.notes.some((note) => note.level === "error"),
      `nothing written and nothing said, ${where}`
    );
    return false;
  }
  for (const column of columns) {
    if (column.role && !match.dropped.includes(column.role)) continue;
    assert.ok(texts.includes(column.name), `column ${column.name} dropped without being named, ${where}\n${texts}`);
  }
  return true;
}

for (const tool of TOOLS)
  test(`a pasted table never gives ${tool.name} a header, a guessed column or a silent loss`, () => {
    const references = referenceCodes(tool);
    const extras = [...EXTRAS, ...(tool.name === "redirects" ? REDIRECT_EXTRAS : [])];
    const named = tool.roles[0].names.map((_, i) => tool.roles.map((r) => r.names[i % r.names.length]));
    for (const r of tool.roles)
      for (const name of r.names) named.push(tool.roles.map((other) => (other === r ? name : other.names[0])));
    const unknown = tool.anyName ? [] : [UNKNOWN.slice(0, tool.roles.length)];
    let written = 0;
    for (const names of [...named, ...unknown])
      for (const extra of extras)
        for (const order of orders(tool.roles.map((r, i) => ({ role: r, name: names[i], values: r.values }))))
          for (const columns of extra.length
            ? [
                [...extra, ...order],
                [...order, ...extra]
              ]
            : [order])
            for (const write of Object.values(DELIMITERS)) {
              const table = [
                columns.map((c) => c.name),
                ...tool.roles[0].values.map((_, row) => columns.map((c) => c.values[row]))
              ];
              const ok = check(tool, references, write(table), columns);
              if (ok) written += 1;
              if (names !== unknown[0] && !extra.length) assert.ok(ok, `${tool.name}: ${write(table)}`);
            }
    assert.ok(written);
  });

for (const tool of TOOLS.filter((t) => !t.headedOnly))
  test(`a list without a header never gives ${tool.name} a guessed column`, () => {
    const references = referenceCodes(tool);
    for (const extra of EXTRAS.filter((e) => !(tool.takesAddresses && e[0]?.name === "Quux")))
      for (const columns of [
        [...extra, ...tool.roles],
        [...tool.roles, ...extra]
      ])
        for (const write of [DELIMITERS.comma, DELIMITERS.tab]) {
          const typed = write(tool.roles[0].values.map((_, row) => columns.map((c) => c.values[row])));
          const result = tool.run(typed);
          const where = `${tool.name}: ${JSON.stringify(typed)}`;
          assert.doesNotMatch(result.code, /RewriteRule \^\$/, where);
          if (references.some((reference) => reference.code === result.code)) continue;
          assert.doesNotMatch(result.code, /other\.example|Acme Corp|Zorb/, where);
          assert.ok(
            result.notes.some((note) => note.level !== "info"),
            where
          );
        }
  });

test("only a written slash redirects the home page from a table", () => {
  for (const typed of ["From,To\nhttps://a.example/,https://a.example/new", "https://a.example\t/new"]) {
    const result = redirects({ rules: typed });
    assert.doesNotMatch(result.code, /RewriteRule/, typed);
    assert.ok(
      result.notes.some((note) => note.level === "error" && /home page/.test(note.text)),
      typed
    );
  }
  assert.match(redirects({ rules: "From,To\n/,/home" }).code, /RewriteRule \^\$ \/home/);
});

test("crawler exports use the old address and never the page that links to it", () => {
  const wanted = "RewriteEngine On\nRewriteRule ^old$ https://a.example/new [R=301,L]";
  for (const typed of [
    "Source,Address,Status Code,Redirect URL\nhttps://a.example/,https://a.example/old,301,https://a.example/new",
    "Source,Address,Final Address\nhttps://a.example/,https://a.example/old,https://a.example/new",
    "Chain Type,Source,Link Type,Anchor Text,Address 1,Status Code 1,Redirect URL 1,Final Address\nHTTP Redirect,https://a.example/blog,Hyperlink,x,https://a.example/old,301,https://a.example/mid,https://a.example/new"
  ])
    assert.equal(redirects({ rules: typed }).code, wanted, typed);
  const links = "Type,Source,Destination,Alt Text,Status Code\nHyperlink,https://a.example/,https://a.example/old,,301";
  const result = redirects({ rules: links });
  assert.equal(result.code, "");
  assert.ok(result.notes.some((note) => /lists links/.test(note.text)));
});

test("every numbered hreflang pair of a crawler export is written, and several pages are refused", () => {
  const header = "Address,Title 1,HTML hreflang 1,HTML hreflang 1 URL,HTML hreflang 2,HTML hreflang 2 URL";
  const row = (page) => `https://a.example/${page},Home,en,https://a.example/${page},fr,https://a.example/fr/${page}`;
  const one = hreflang({ entries: `${header}\n${row("a")}` });
  assert.match(one.code, /hreflang="en"[\s\S]*hreflang="fr"/);
  const two = hreflang({ entries: `${header}\n${row("a")}\n${row("b")}` });
  assert.equal(two.code, "");
  assert.ok(two.notes.some((note) => /several pages/.test(note.text)));
});

test("a heading line is named in a neutral note, never an error and never output", () => {
  const cases = [
    ["Root Domain", "spam.example", (v) => disavow({ entries: v })],
    ["Ref. Domain,TF", "spam.example,40", (v) => disavow({ entries: v })],
    ["My URLs", "https://a.example/", (v) => sitemapXml({ urls: v })],
    ["URL Inspection", "https://a.example/", (v) => sitemapXml({ urls: v })],
    ["Paths to block", "/cart", (v) => robotsTxt({ disallow: v })],
    ["Block these:", "/cart", (v) => robotsTxt({ disallow: v })],
    ["Bots to block", "FooBot", (v) => robotsTxt({ customBlocked: v })],
    ["My redirects", "/a /b", (v) => redirects({ rules: v })],
    ["Top 404s", "/a /b", (v) => redirects({ rules: v })],
    ["Title\tContent", "Do you ship?\tYes.", (v) => schemaMarkup({ schemaType: "FAQPage", faq: v })],
    ["FAQ\tResponse", "Do you ship?\tYes.", (v) => schemaMarkup({ schemaType: "FAQPage", faq: v })],
    ["Query,Reply", "Do you ship?,Yes.", (v) => schemaMarkup({ schemaType: "FAQPage", faq: v })]
  ];
  for (const [heading, line, run] of cases) {
    const result = run(`${heading}\n${line}`);
    assert.equal(result.code, run(line).code, heading);
    assert.deepEqual(
      result.notes.filter((note) => note.level === "error"),
      [],
      heading
    );
    assert.ok(
      result.notes.some((note) => note.level === "info" && /read as a heading/.test(note.text)),
      heading
    );
  }
});

test("a markdown table of paths keeps every row", () => {
  const result = robotsTxt({ disallow: "| Folder | Why |\n|---|---|\n| /cart | private |" });
  assert.match(result.code, /Disallow: \/cart\n/);
});
