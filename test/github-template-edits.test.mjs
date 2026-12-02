import assert from "node:assert/strict";
import { test } from "node:test";
import { transformSync } from "esbuild";
import fc from "fast-check";
import { canonicalJsonLd, liveFieldMatches, readHeadFields, validateOp } from "../shared/fix-apply/ops.js";
import {
  editHtml,
  editNextPage,
  planTemplateEdits,
  readNextMetadata,
  templateFor,
  templatePathsToRead
} from "../shared/fix-apply/repo-templates.js";
import { KIT_FOLDER, planFixPullRequest } from "../shared/github-fix-pr.js";

const RUNS = { numRuns: 300 };
const SITE = "https://acme.example";

function repoOf(paths, packageJson) {
  return { paths: new Set(paths), packageJson };
}

test("pages map to exactly one template, or to a reason", () => {
  const html = repoOf(["index.html", "about.html", "blog/index.html", "public/pricing/index.html", "docs/x.html"]);
  assert.deepEqual(templateFor(`${SITE}/`, html), { path: "index.html", kind: "html" });
  assert.deepEqual(templateFor(`${SITE}/about`, html), { path: "about.html", kind: "html" });
  assert.deepEqual(templateFor(`${SITE}/blog/`, html), { path: "blog/index.html", kind: "html" });
  assert.deepEqual(templateFor(`${SITE}/blog`, html), { path: "blog/index.html", kind: "html" });
  assert.deepEqual(templateFor(`${SITE}/pricing`, html), { path: "public/pricing/index.html", kind: "html" });
  assert.match(templateFor(`${SITE}/about?ref=x`, html).reason, /query string/);
  assert.match(templateFor(`${SITE}/missing`, html).reason, /No template/);
  assert.match(templateFor(`${SITE}/`, repoOf(["index.html", "public/index.html"])).reason, /More than one/);

  const next = repoOf(
    [
      "app/page.tsx",
      "app/layout.tsx",
      "app/(marketing)/about/page.tsx",
      "app/blog/[slug]/page.tsx",
      "app/_drafts/x/page.tsx",
      "src/app/pricing/page.jsx",
      "public/legacy.html"
    ],
    { dependencies: { next: "15" } }
  );
  assert.deepEqual(templateFor(`${SITE}/`, next), { path: "app/page.tsx", kind: "next" });
  assert.deepEqual(templateFor(`${SITE}/about/`, next), { path: "app/(marketing)/about/page.tsx", kind: "next" });
  assert.deepEqual(templateFor(`${SITE}/pricing`, next), { path: "src/app/pricing/page.jsx", kind: "next" });
  assert.match(templateFor(`${SITE}/blog/hello`, next).reason, /No template/, "dynamic routes are never edited");
  assert.match(templateFor(`${SITE}/legacy`, next).reason, /No template/, "html files in a Next.js app are not pages");

  const astro = repoOf(["index.html", "src/pages/index.astro"], { dependencies: { astro: "5" } });
  assert.match(templateFor(`${SITE}/`, astro).reason, /No template/);
  assert.deepEqual(templatePathsToRead([{ pageUrl: `${SITE}/` }], { paths: ["index.html"], truncated: true }), []);
});

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <!-- <title>commented out</title> -->
    <title>Old title</title>
    <meta name="description" content="Old description">
    <meta property="og:title" content='Old share'>
  </head>
  <body>
    <h1>Hello</h1>
    <title>not the head</title>
  </body>
</html>
`;

test("static HTML: existing tags are rewritten in place, missing ones are added to <head>", () => {
  const title = editHtml(HTML, "title", 'Widgets & "gadgets" <best>').source;
  assert.match(title, /<title>Widgets &amp; "gadgets" &lt;best&gt;<\/title>/);
  assert.match(title, /<!-- <title>commented out<\/title> -->/, "comments are left alone");
  assert.match(title, /<title>not the head<\/title>/, "the body is left alone");
  assert.equal(title.replace(/<title>Widgets[^<]*<\/title>/, "<title>Old title</title>"), HTML);

  const description = editHtml(HTML, "description", 'Say "hi" & bye').source;
  assert.match(description, /<meta name="description" content="Say &quot;hi&quot; &amp; bye">/);
  const share = editHtml(HTML, "og:title", "New share").source;
  assert.match(share, /<meta property="og:title" content="New share">/);

  const canonical = editHtml(HTML, "canonical", `${SITE}/`).source;
  assert.match(
    canonical,
    / {4}<meta property="og:title" content='Old share'>\n {4}<link rel="canonical" href="https:\/\/acme.example\/">\n {2}<\/head>/
  );

  const ld = editHtml(HTML, "jsonLd", '{"@type":"Organization","name":"</script><b>"}').source;
  assert.equal(ld.includes("</script><b>"), false, "a script end tag in the data can't close the block");
  assert.deepEqual(readHeadFields(ld).jsonLdBlocks, [{ "@type": "Organization", name: "</script><b>" }]);
  assert.match(editHtml(ld, "jsonLd", '{"@type":"Organization","name":"Other"}').reason, /already has Organization/);
  assert.equal(editHtml(ld, "jsonLd", '{"@type":"Organization","name":"</script><b>"}').source, ld);

  const crlf = HTML.replace(/\n/g, "\r\n");
  assert.doesNotMatch(editHtml(crlf, "canonical", `${SITE}/`).source, /[^\r]\n/, "line endings are kept");
  assert.match(editHtml(crlf, "canonical", `${SITE}/`).source, /\r\n {4}<link rel="canonical"[^\n]*\r\n {2}<\/head>/);
  const xhtml = HTML.replace('<meta charset="utf-8">', '<meta charset="utf-8" />');
  assert.match(
    editHtml(xhtml, "canonical", `${SITE}/`).source,
    /<link rel="canonical" href="https:\/\/acme.example\/" \/>/
  );
});

test("static HTML: templates, shells and ambiguous tags are refused", () => {
  assert.match(editHtml(HTML.replace("Old title", "{{ page.title }}"), "title", "x").reason, /template tags/);
  assert.match(editHtml(HTML.replace("Old title", "<?php echo $t ?>"), "description", "x").reason, /template tags/);
  assert.match(editHtml(`---\nlayout: post\n---\n${HTML}`, "title", "x").reason, /front matter/);
  assert.match(editHtml(HTML.replace("<h1>Hello</h1>", '<div id="root"></div>'), "title", "x").reason, /app shell/);
  assert.match(editHtml(HTML.replace("</head>", "<title>Two</title></head>"), "title", "x").reason, /more than one/);
  const twoDescriptions = HTML.replace("</head>", '<meta name="description" content="b"></head>');
  assert.match(editHtml(twoDescriptions, "description", "x").reason, /more than one/);
  assert.match(editHtml("<p>No head</p>", "title", "x").reason, /exactly one <head>/);
});

const text = fc.stringMatching(/^[A-Za-z0-9 &<>"'é—|:,.!?/-]{1,60}$/).filter((value) => value.trim().length > 0);
const headPart = fc.constantFrom(
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width">',
  "<title>Existing</title>",
  "<TITLE data-x='1'>Upper</TITLE>",
  '<meta name="description" content="Existing &amp; old">',
  "<meta content='Reordered' name='description'>",
  '<link rel="canonical" href="https://acme.example/old">',
  '<link href="https://acme.example/x" rel="alternate canonical">',
  '<meta property="og:title" content="og old" />',
  '<meta property="og:description" content="og old">',
  '<script type="application/ld+json">{"@type":"WebSite","name":"x"}</script>',
  '<link rel="stylesheet" href="/a.css">',
  "<!-- <title>ignored</title> -->",
  '<script>var s = "</he" + "ad>";</script>'
);
const htmlDoc = fc
  .record({
    parts: fc.uniqueArray(headPart, { maxLength: 8 }),
    indent: fc.constantFrom("", "  ", "    ", "\t"),
    newline: fc.constantFrom("\n", "\r\n"),
    body: fc.constantFrom("<h1>Hi</h1>", "<main><title>x</title></main>", "")
  })
  .map(
    ({ parts, indent, newline, body }) =>
      `<!doctype html>${newline}<html>${newline}<head>${newline}${parts.map((part) => `${indent}${part}`).join(newline)}${newline}</head>${newline}<body>${body}</body>${newline}</html>${newline}`
  );
const htmlOp = fc.oneof(
  fc.record({ key: fc.constantFrom("title", "description", "og:title", "og:description"), value: text }),
  fc.record({
    key: fc.constant("canonical"),
    value: fc.stringMatching(/^[a-z0-9/-]{0,20}$/).map((path) => `${SITE}/${path}`)
  }),
  fc.record({
    key: fc.constant("jsonLd"),
    value: fc
      .record({ type: fc.constantFrom("Organization", "Product", "FAQPage"), name: text })
      .map(({ type, name }) => JSON.stringify({ "@context": "https://schema.org", "@type": type, name }))
  })
);

function untouchedFields(before, after, key) {
  const a = readHeadFields(before);
  const b = readHeadFields(after);
  for (const field of ["title", "description", "canonical", "og:title", "og:description"]) {
    if (field !== key) assert.equal(b[field], a[field], `${field} changed while editing ${key}`);
  }
}

function coverage() {
  const counts = {};
  return {
    count(key, edited) {
      counts[key] ||= { edited: 0, refused: 0 };
      counts[key][edited ? "edited" : "refused"] += 1;
    },
    assertMostlyEdited(keys) {
      for (const key of keys) {
        const { edited = 0, refused = 0 } = counts[key] || {};
        assert.ok(edited > refused, `${key}: only ${edited} of ${edited + refused} runs were edited`);
      }
    }
  };
}

test("property: an HTML edit reads back as the new value, keeps every other tag and the body, and is idempotent", () => {
  const seen = coverage();
  fc.assert(
    fc.property(htmlDoc, htmlOp, (doc, raw) => {
      const checked = validateOp({ pageUrl: `${SITE}/`, ...raw }, SITE);
      fc.pre(checked.ok);
      const { key, value } = checked.op;
      const result = editHtml(doc, key, value);
      seen.count(key, Boolean(result.source));
      if (!result.source) return;
      assert.ok(liveFieldMatches(key, value, readHeadFields(result.source)), `${key} did not read back`);
      untouchedFields(doc, result.source, key);
      const bodyOf = (source) => source.slice(source.lastIndexOf("</head>"));
      assert.equal(bodyOf(result.source), bodyOf(doc));
      const plan = planTemplateEdits([checked.op], {
        paths: ["index.html"],
        templates: { "index.html": result.source }
      });
      assert.deepEqual(plan.edits, [], "applying the same fix again changes nothing");
      assert.deepEqual(plan.skipped, []);
    }),
    RUNS
  );
  seen.assertMostlyEdited(["title", "description", "canonical", "og:title", "og:description", "jsonLd"]);
});

function evaluateNextPage(source) {
  const { code } = transformSync(source, { loader: "tsx", format: "cjs", jsx: "automatic" });
  const module = { exports: {} };
  const element = (type, props) => ({ type, props });
  const require = (name) =>
    name === "react/jsx-runtime"
      ? { jsx: element, jsxs: element, Fragment: "Fragment" }
      : new Proxy({}, { get: () => () => null });
  new Function("module", "exports", "require", code)(module, module.exports, require);
  return module.exports;
}

function scripts(node, found = []) {
  if (!node || typeof node !== "object") return found;
  if (Array.isArray(node)) {
    for (const child of node) scripts(child, found);
    return found;
  }
  if (node.type === "script" && node.props?.type === "application/ld+json") {
    found.push(JSON.parse(node.props.dangerouslySetInnerHTML.__html));
  }
  scripts(node.props?.children, found);
  return found;
}

function nextField(metadata = {}, key) {
  return {
    title: metadata.title,
    description: metadata.description,
    canonical: metadata.alternates?.canonical,
    "og:title": metadata.openGraph?.title,
    "og:description": metadata.openGraph?.description
  }[key];
}

const NEXT_PAGE = `import Image from "next/image";
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Old title',
  openGraph: { images: ["/a.png"] },
};

export default function Home() {
  const greeting = "hi";
  return (
    <main className="p-4" data-x={"a>b"}>
      <p>Don't panic, {greeting}</p>
    </main>
  );
}
`;

test("Next.js: metadata fields are set in the page's metadata export and JSON-LD is rendered by the page", async () => {
  const cases = [
    ["title", "It's new", (m) => m.title],
    ["description", 'Says "hi"', (m) => m.description],
    ["canonical", `${SITE}/`, (m) => m.alternates.canonical],
    ["og:title", "Share me", (m) => m.openGraph.title]
  ];
  for (const [key, value, read] of cases) {
    const edited = editNextPage(NEXT_PAGE, key, value).source;
    const page = evaluateNextPage(edited);
    assert.equal(read(page.metadata), value);
    assert.deepEqual(page.metadata.openGraph.images, ["/a.png"], "inherited settings are kept");
    assert.equal(readNextMetadata(edited)[key], value);
  }
  const ld = editNextPage(NEXT_PAGE, "jsonLd", '{"@type":"WebSite","name":"</script>"}').source;
  assert.deepEqual(scripts(await evaluateNextPage(ld).default()), [{ "@type": "WebSite", name: "</script>" }]);
  assert.equal(ld.includes('</script>"'), false);

  const bare = "export default function About() {\n  return <div>About</div>;\n}\n";
  assert.equal(evaluateNextPage(editNextPage(bare, "title", "About us").source).metadata.title, "About us");
  const imports =
    'import a from "a"\nimport { b } from "b";\n\nexport default async function P() {\n  return <>x</>;\n}\n';
  assert.equal(evaluateNextPage(editNextPage(imports, "description", "d").source).metadata.description, "d");
});

test("Next.js: pages whose metadata lives in code are left for a person", () => {
  const reason = (source, key = "title") => editNextPage(source, key, "x").reason;
  assert.match(reason(`"use client";\n${NEXT_PAGE}`), /use client/);
  assert.match(reason(`${NEXT_PAGE}\nexport async function generateMetadata() { return {}; }\n`), /generateMetadata/);
  assert.match(reason(NEXT_PAGE.replace("'Old title'", "`${site} title`")), /built in code/);
  assert.match(reason(NEXT_PAGE.replace("'Old title'", "{ default: 'a', template: '%s | b' }")), /built in code/);
  assert.match(
    reason("export default function P() {\n  return <div />;\n}\n", "og:title"),
    /replace the share settings/
  );
  assert.match(reason(NEXT_PAGE.replace("title: 'Old title',", "...base,")), /spreads other values/);
  assert.match(reason(NEXT_PAGE, "og:image"), /can't be set/);
  assert.match(reason("export default function P() {\n  return <Hero />;\n}\n", "jsonLd"), /self-closing/);
  const handler = "export default function P() {\n  const go = () => 1;\n  return <div />;\n}\n";
  assert.match(reason(handler, "jsonLd"), /too complex/);
});

const metadataProp = fc.constantFrom(
  "title: 'Existing'",
  'title: "With \\"quotes\\""',
  "description: 'Old & stale'",
  "'description': \"quoted key\"",
  "alternates: { canonical: '/old' }",
  "alternates: {}",
  "openGraph: { images: ['/og.png'] }",
  "openGraph: {\n    title: 'og',\n    siteName: 'Acme',\n  }",
  "robots: { index: true }",
  "keywords: ['a', 'b']",
  "// a comment, title: 'no'\n  icons: '/i.png'"
);
const nextSource = fc
  .record({
    props: fc.uniqueArray(metadataProp, {
      maxLength: 5,
      selector: (prop) => prop.replace(/^\W*/, "").split(/\W/)[0]
    }),
    typed: fc.boolean(),
    hasMetadata: fc.boolean(),
    trailingComma: fc.boolean(),
    jsxBody: fc.constantFrom("<main>Don't stop</main>", '(\n    <section id="a">{`x`}</section>\n  )', "<>ok</>")
  })
  .map(({ props, typed, hasMetadata, trailingComma, jsxBody }) => {
    const header = `import type { Metadata } from "next";\nimport Link from "next/link";\n`;
    const body = props.length ? `\n  ${props.join(",\n  ")}${trailingComma ? "," : ""}\n` : "";
    const metadata = hasMetadata ? `\nexport const metadata${typed ? ": Metadata" : ""} = {${body}};\n` : "";
    return `${header}${metadata}\nexport default function Page() {\n  return ${jsxBody};\n}\n`;
  });
const nextOp = fc.oneof(
  fc.record({ key: fc.constantFrom("title", "description", "og:title", "og:description"), value: text }),
  fc.record({
    key: fc.constant("canonical"),
    value: fc.stringMatching(/^[a-z0-9/-]{0,20}$/).map((path) => `${SITE}/${path}`)
  }),
  fc.record({
    key: fc.constant("jsonLd"),
    value: text.map((name) => JSON.stringify({ "@type": "Organization", name }))
  })
);

test("property: a Next.js edit compiles, sets exactly the requested field and keeps every other field", async () => {
  const seen = coverage();
  await fc.assert(
    fc.asyncProperty(nextSource, nextOp, async (source, raw) => {
      const checked = validateOp({ pageUrl: `${SITE}/`, ...raw }, SITE);
      fc.pre(checked.ok);
      const { key, value } = checked.op;
      const before = evaluateNextPage(source);
      const result = editNextPage(source, key, value);
      seen.count(key, Boolean(result.source));
      if (!result.source) return;
      const after = evaluateNextPage(result.source);
      if (key === "jsonLd") {
        assert.deepEqual(scripts(await after.default()).map(canonicalJsonLd), [canonicalJsonLd(value)]);
        assert.deepEqual(after.metadata, before.metadata);
        return;
      }
      assert.equal(nextField(after.metadata, key), value);
      for (const other of ["title", "description", "canonical", "og:title", "og:description"]) {
        if (other !== key) assert.equal(nextField(after.metadata, other), nextField(before.metadata, other));
      }
      const keep = (metadata = {}) => {
        const { title, description, alternates, openGraph, ...rest } = metadata;
        const { canonical, ...alt } = alternates || {};
        const { title: t, description: d, ...og } = openGraph || {};
        return { rest, alt, og, hadOg: Boolean(openGraph), title: title === undefined, description, canonical, t, d };
      };
      assert.deepEqual(keep(after.metadata).rest, keep(before.metadata).rest);
      assert.deepEqual(keep(after.metadata).og, keep(before.metadata).og);
      assert.equal(keep(after.metadata).hadOg, keep(before.metadata).hadOg, "openGraph is never added to a page");
      const again = planTemplateEdits([checked.op], {
        paths: ["app/page.tsx"],
        packageJson: { dependencies: { next: "15" } },
        templates: { "app/page.tsx": result.source }
      });
      assert.deepEqual(again.edits, [], "applying the same fix again changes nothing");
    }),
    { numRuns: 200 }
  );
  seen.assertMostlyEdited(["title", "description", "canonical", "jsonLd"]);
});

test("a plan edits each template once, skips what it can't do with a reason, and never edits the kit folder", () => {
  const ops = [
    { pageUrl: `${SITE}/`, key: "title", value: "Home | Acme" },
    { pageUrl: `${SITE}/`, key: "description", value: "Acme makes widgets." },
    { pageUrl: `${SITE}/about`, key: "description", value: "About Acme." },
    { pageUrl: `${SITE}/gone`, key: "title", value: "Gone" },
    { pageUrl: `${SITE}/`, key: "og:image", value: null }
  ];
  const plan = planTemplateEdits(ops, {
    paths: ["index.html", "about.html"],
    templates: { "index.html": HTML, "about.html": HTML.replace("Old description", "About Acme.") }
  });
  assert.deepEqual(
    plan.edits.map((edit) => [edit.path, edit.changes.map((change) => change.key)]),
    [["index.html", ["title", "description"]]]
  );
  assert.deepEqual(plan.edits[0].changes[0].before, "Old title");
  assert.deepEqual(
    plan.skipped.map((skip) => [skip.pageUrl, skip.key]),
    [
      [`${SITE}/gone`, "title"],
      [`${SITE}/`, "og:image"]
    ]
  );
  const truncated = planTemplateEdits(ops.slice(0, 1), { paths: ["index.html"], truncated: true, templates: {} });
  assert.match(truncated.skipped[0].reason, /too large/);
});

test("property: a fix pull request only changes existing files it announces as edited templates", () => {
  const pages = ["/", "/about", "/blog/", "/pricing"];
  const files = ["index.html", "about.html", "blog/index.html", "public/pricing.html", `${KIT_FOLDER}/index.html`];
  const report = {
    url: `${SITE}/`,
    findings: [],
    repairPlan: []
  };
  fc.assert(
    fc.property(
      fc.subarray(files),
      fc.array(fc.record({ page: fc.constantFrom(...pages), op: htmlOp }), { maxLength: 8 }),
      (paths, raw) => {
        const ops = raw.map(({ page, op }) => ({ pageUrl: `${SITE}${page}`, ...op }));
        const templates = Object.fromEntries(paths.map((path) => [path, HTML]));
        const plan = planFixPullRequest(report, { paths, ops, templates: new Map(Object.entries(templates)) });
        const existing = new Set(paths);
        const editedPaths = plan.edited.map((edit) => edit.path);
        for (const file of plan.files) {
          if (file.path.startsWith(`${KIT_FOLDER}/`)) {
            assert.equal(editedPaths.includes(file.path), false);
            continue;
          }
          if (existing.has(file.path)) assert.ok(editedPaths.includes(file.path), `${file.path} changed unannounced`);
        }
        assert.equal(new Set(plan.files.map((file) => file.path)).size, plan.files.length);
        for (const edit of plan.edited) {
          assert.ok(plan.body.includes(`\`${edit.path}\``), "every edited file is named in the pull request");
          const file = plan.files.find((entry) => entry.path === edit.path);
          for (const change of edit.changes) {
            assert.ok(liveFieldMatches(change.key, change.after, readHeadFields(file.content)));
          }
        }
      }
    ),
    RUNS
  );
});
