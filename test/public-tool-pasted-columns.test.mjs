import assert from "node:assert/strict";
import { test } from "node:test";
import { disavow, hreflang, llmsTxt, robotsTxt, schemaMarkup, sitemapXml } from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";

const listBox = (name, generate, field, header, data, values = {}) => ({
  name,
  header,
  data,
  run: (typed) => generate({ ...values, [field]: typed })
});

const LIST_BOXES = [
  listBox(
    "breadcrumbs",
    schemaMarkup,
    "breadcrumbs",
    ["Name", "URL"],
    [
      ["Home", "https://a.example/"],
      ["Shoes, boots", "https://a.example/s"]
    ],
    { schemaType: "BreadcrumbList" }
  ),
  listBox(
    "FAQ",
    schemaMarkup,
    "faq",
    ["Question", "Answer"],
    [
      ["Do you ship?", "Yes, worldwide."],
      ["Do you fit?", "Yes."]
    ],
    { schemaType: "FAQPage" }
  ),
  listBox(
    "profile links",
    schemaMarkup,
    "sameAs",
    ["Profile URL", "Note"],
    [
      ["https://social.example/a", ""],
      ["https://wiki.example/b", ""]
    ],
    { schemaType: "Organization", name: "A", url: "https://a.example/" }
  ),
  listBox(
    "robots paths to block",
    robotsTxt,
    "disallow",
    ["Path", "Note"],
    [
      ["/cart", ""],
      ["/account", ""]
    ]
  ),
  listBox(
    "robots exceptions",
    robotsTxt,
    "allow",
    ["URL path", "Note"],
    [
      ["/cart/help", ""],
      ["/account/help", ""]
    ]
  ),
  listBox(
    "other crawlers",
    robotsTxt,
    "customBlocked",
    ["User-agent", "Note"],
    [
      ["BazBot", ""],
      ["QuxBot", ""]
    ]
  ),
  listBox(
    "sitemap addresses",
    robotsTxt,
    "sitemaps",
    ["Sitemap URL", "Note"],
    [
      ["https://a.example/sitemap.xml", ""],
      ["https://a.example/news.xml", ""]
    ]
  ),
  listBox(
    "llms.txt",
    llmsTxt,
    "links",
    ["Title", "URL", "Note"],
    [
      ["Docs", "https://a.example/docs", "good, really"],
      ["Blog", "https://a.example/blog", "news"]
    ],
    { siteName: "A", summary: "A site." }
  ),
  listBox(
    "hreflang",
    hreflang,
    "entries",
    ["Language", "URL"],
    [
      ["en", "https://a.example/"],
      ["fr", "https://a.example/fr"]
    ]
  ),
  listBox(
    "redirects",
    redirects,
    "rules",
    ["Old URL", "New URL"],
    [
      ["/old", "/new"],
      ["/from", "/to"]
    ]
  ),
  listBox(
    "redirects with From and To",
    redirects,
    "rules",
    ["From", "To"],
    [
      ["/old", "/new"],
      ["/from", "/to"]
    ]
  ),
  listBox(
    "sitemap URLs",
    sitemapXml,
    "urls",
    ["URL", "Last modified"],
    [
      ["https://a.example/1", ""],
      ["https://a.example/2", ""]
    ]
  ),
  listBox(
    "disavow",
    disavow,
    "entries",
    ["Domain", "Note"],
    [
      ["spam.example", ""],
      ["https://bad.example/page", ""]
    ]
  )
];

const csv = (cell) => (cell.includes(",") ? `"${cell}"` : cell);
const FORMS = {
  comma: (rows) => rows.map((row) => row.map(csv).join(",")).join("\n"),
  tab: (rows) => rows.map((row) => row.join("\t")).join("\n"),
  table: ([header, ...data]) =>
    [header, header.map(() => "---"), ...data].map((row) => `| ${row.join(" | ")} |`).join("\n")
};
const WRAPS = { plain: "", bold: "**", italic: "_", starred: "*", code: "`" };
const wrapped = (rows, mark) =>
  rows.map((row) => row.map((cell) => (cell && !(mark === "*" && cell.startsWith("/")) ? mark + cell + mark : cell)));

const reference = ({ header, data, run }) =>
  run(
    FORMS.tab([header, ...data])
      .split("\n")
      .slice(1)
      .join("\n")
  );
const faults = (result) => result.notes.filter((note) => note.level === "error").map((note) => note.text);

for (const box of LIST_BOXES)
  test(`a header row and markdown around values are not read as ${box.name}`, () => {
    const expected = reference(box);
    assert.deepEqual(faults(expected), []);
    for (const [form, write] of Object.entries(FORMS))
      for (const [style, mark] of Object.entries(WRAPS)) {
        const typed = write(wrapped([box.header, ...box.data], mark));
        const actual = box.run(typed);
        assert.equal(actual.code, expected.code, `${form}, ${style}: ${typed}`);
        assert.deepEqual(faults(actual), [], `${form}, ${style}: ${typed}`);
      }
    for (const [style, mark] of Object.entries(WRAPS)) {
      const typed = wrapped(box.data, mark)
        .map((row) => `* ${row.filter(Boolean).join("\t")}`)
        .join("\n");
      assert.equal(box.run(typed).code, expected.code, `bulleted, ${style}: ${typed}`);
    }
  });

test("a single spreadsheet column drops its URL header without an error", () => {
  for (const result of [
    sitemapXml({ urls: "URL\nhttps://a.example/1" }),
    disavow({ entries: "URL\nhttps://a.example/1" }),
    schemaMarkup({
      schemaType: "Organization",
      name: "A",
      url: "https://a.example/",
      sameAs: "URL\nhttps://b.example/"
    })
  ]) {
    assert.deepEqual(faults(result), []);
    assert.ok(!result.notes.some((note) => /skipped|"URL"/.test(note.text)));
  }
});

test("a header word on its own, with nothing under it, is still read as typed", () => {
  assert.match(robotsTxt({ disallow: "status" }).code, /Disallow: \/status/);
});

test("comma separated pairs without a header row are read", () => {
  assert.equal(
    hreflang({ entries: "en,https://a.example/\nfr,https://a.example/fr?x=1,2" }).code,
    hreflang({ entries: "en | https://a.example/\nfr | https://a.example/fr?x=1,2" }).code
  );
  assert.equal(
    schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: 'Home,https://a.example/\n"Shoes, boots",' }).code,
    schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "Home | https://a.example/\nShoes, boots" }).code
  );
  assert.match(
    llmsTxt({ siteName: "A", links: "Docs,https://a.example/,good" }).code,
    /- \[Docs\]\(https:\/\/a\.example\/\): good/
  );
});

test("an asterisk wildcard path in robots.txt is not taken for italics", () => {
  assert.match(robotsTxt({ disallow: "*/search*" }).code, /Disallow: \*\/search\*\n/);
});

test("a dash or arrow before a same line FAQ answer is left out of the answer", () => {
  for (const mark of ["-", "–", "—", "->", "=>", "→"]) {
    const { code } = schemaMarkup({ schemaType: "FAQPage", faq: `Why? ${mark} Because.` });
    assert.match(code, /"text": "Because\."/, mark);
  }
  assert.match(schemaMarkup({ schemaType: "FAQPage", faq: "How cold? -5 degrees." }).code, /"-5 degrees\."/);
});
