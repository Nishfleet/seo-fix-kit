import assert from "node:assert/strict";
import test from "node:test";
import {
  editAstroPage,
  editHtml,
  editJsxHead,
  editNextPagesPage,
  editRemixRoute,
  editSveltePage,
  editVueFile,
  planTemplateEdits,
  templateFor,
  templatePathsToRead
} from "../shared/fix-apply/repo-templates.js";
import { planFixPullRequest } from "../shared/github-fix-pr.js";

const ORIGIN = "https://tools.example";
const JSON_LD = JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "Tools" });

function plan(files, ops, extra = {}) {
  const templates = new Map(Object.entries(files));
  return planTemplateEdits(ops, {
    paths: [...templates.keys()],
    packageJson: JSON.parse(templates.get("package.json") || "{}"),
    templates,
    ...extra
  });
}

const op = (key, value, path = "/") => ({ pageUrl: `${ORIGIN}${path}`, key, value });

test("Next.js pages router: edits the page's next/head and adds one when the page has none", () => {
  const page = `import Head from "next/head";

export default function Home() {
  return (
    <>
      <Head>
        <title>Home</title>
      </Head>
      <main />
    </>
  );
}
`;
  const titled = editNextPagesPage(page, "title", "Tools & more");
  assert.match(titled.source, /<title>\{"Tools & more"\}<\/title>/);
  const described = editNextPagesPage(page, "description", "Borrow tools for free.");
  assert.match(described.source, /<meta name="description" content="Borrow tools for free\." \/>\n {6}<\/Head>/);

  const bare = `export default function About() {\n  return (\n    <main>\n      <h1>About</h1>\n    </main>\n  );\n}\n`;
  const created = editNextPagesPage(bare, "description", "About the library.");
  assert.match(created.source, /^import Head from "next\/head";\n\nexport default function About/);
  assert.match(
    created.source,
    /<main>\n {6}<Head>\n {8}<meta name="description" content="About the library\." \/>\n {6}<\/Head>/
  );

  const built = editNextPagesPage(page.replace("<title>Home</title>", "<title>{pageTitle}</title>"), "title", "New");
  assert.match(built.reason, /built in code/);
});

test("Next.js pages router routes map to pages/ files, skipping _app, _document and api", () => {
  const repo = {
    paths: new Set([
      "pages/index.tsx",
      "pages/about.tsx",
      "pages/_app.tsx",
      "pages/api/hello.ts",
      "pages/blog/[slug].tsx"
    ]),
    packageJson: { dependencies: { next: "15.0.0" } }
  };
  assert.deepEqual(templateFor(`${ORIGIN}/about`, repo), { path: "pages/about.tsx", kind: "next-pages" });
  assert.deepEqual(templateFor(`${ORIGIN}/`, repo), { path: "pages/index.tsx", kind: "next-pages" });
  assert.ok(templateFor(`${ORIGIN}/api/hello`, repo).reason);
  assert.ok(templateFor(`${ORIGIN}/blog/post`, repo).reason, "dynamic routes have no single template");
});

test("Nuxt: sets useSeoMeta fields and useHead links, and writes a script setup block when there is none", () => {
  const page = `<script setup lang="ts">
useSeoMeta({
  title: "Home"
});
</script>

<template><main /></template>
`;
  const titled = editVueFile(page, "title", "Borrow tools");
  assert.match(titled.source, /useSeoMeta\(\{\n {2}title: "Borrow tools"\n\}\);/);
  const described = editVueFile(page, "og:description", "Free tools.");
  assert.match(described.source, /ogDescription: "Free tools\.",/);
  const canonical = editVueFile(page, "canonical", `${ORIGIN}/`);
  assert.match(
    canonical.source,
    /useHead\(\{\n {2}link: \[\{ rel: "canonical", href: "https:\/\/tools\.example\/" \}\],\n\}\);/
  );
  const updated = editVueFile(canonical.source, "canonical", `${ORIGIN}/home`);
  assert.match(updated.source, /href: "https:\/\/tools\.example\/home"/);
  assert.equal((updated.source.match(/rel: "canonical"/g) || []).length, 1);
  const jsonLd = editVueFile(page, "jsonLd", JSON_LD);
  assert.match(jsonLd.source, /script: \[\{ type: "application\/ld\+json", innerHTML: "\{\\"@context\\"/);

  const templateOnly = "<template><main /></template>\n";
  const created = editVueFile(templateOnly, "description", "Free tools.");
  assert.equal(
    created.source,
    `<script setup>\nuseSeoMeta({\n  description: "Free tools.",\n});\n</script>\n\n${templateOnly}`
  );

  const options = `<script>\nexport default { head() { return {}; } };\n</script>\n<template><main /></template>\n`;
  assert.match(editVueFile(options, "title", "x").reason, /Options API/);
  const computed = `<script setup>\nuseSeoMeta(seo);\n</script>\n`;
  assert.match(editVueFile(computed, "title", "x").reason, /in code/);
});

test("SvelteKit: edits <svelte:head>, escapes braces, and refuses a second title next to the layout's", () => {
  const page = `<script>\n  let year = 2026;\n</script>\n\n<svelte:head>\n  <title>Home</title>\n</svelte:head>\n\n<main />\n`;
  const titled = editSveltePage(page, "title", "Tools {and} more");
  assert.match(titled.source, /<title>Tools &#123;and&#125; more<\/title>/);
  const jsonLd = editSveltePage(page, "jsonLd", JSON_LD);
  assert.match(jsonLd.source, /\{@html "<script type=\\"application\/ld\+json\\">\{.*<\\\/script>"\}/);
  const bare = `<script>\n  let year = 2026;\n</script>\n\n<main />\n`;
  const created = editSveltePage(bare, "description", "Free tools.");
  assert.match(
    created.source,
    /<\/script>\n\n<svelte:head>\n {2}<meta name="description" content="Free tools\." \/>\n<\/svelte:head>\n\n<main/
  );
  const layout = `<svelte:head>\n  <title>Tools</title>\n</svelte:head>\n<slot />\n`;
  const refused = editSveltePage(bare, "title", "About", {
    read: (path) => (path === "src/routes/+layout.svelte" ? layout : undefined)
  });
  assert.match(refused.reason, /\+layout\.svelte sets the title/);
  assert.match(editSveltePage(page.replace("Home", "{title}"), "title", "x").reason, /built in code/);
});

test("Astro: sets a layout prop on the page, or edits the page's own <head>", () => {
  const layout = `---
const { title, description } = Astro.props;
---
<html><head>
  <title>{title}</title>
  {description && <meta name="description" content={description} />}
</head><body><slot /></body></html>
`;
  const page = `---\nimport Layout from "../layouts/Layout.astro";\n---\n\n<Layout title="Home">\n  <main />\n</Layout>\n`;
  const ctx = {
    path: "src/pages/index.astro",
    read: (path) => (path === "src/layouts/Layout.astro" ? layout : undefined)
  };
  assert.match(editAstroPage(page, "title", "Tools", ctx).source, /<Layout title="Tools">/);
  assert.match(
    editAstroPage(page, "description", 'Say "hi"', ctx).source,
    /<Layout title="Home" description=\{"Say \\"hi\\""\}>/
  );
  assert.match(editAstroPage(page, "canonical", `${ORIGIN}/`, ctx).reason, /doesn't take the canonical URL as a prop/);
  const jsonLd = editAstroPage(page, "jsonLd", JSON_LD, ctx);
  assert.match(jsonLd.source, /<Layout title="Home">\n {2}<script type="application\/ld\+json" set:html=\{"\{/);

  const own = `---\nconst year = 2026;\n---\n<html><head>\n  <title>Home</title>\n</head><body /></html>\n`;
  assert.match(
    editAstroPage(own, "description", "Free.").source,
    /<title>Home<\/title>\n {2}<meta name="description" content="Free\.">/
  );
});

test("Remix and React Router: edit the route's meta array, append missing tags, and keep the root's meta intact", () => {
  const route = `import type { MetaFunction } from "@remix-run/node";

export const meta: MetaFunction = () => {
  return [
    { title: "Home" },
    { property: "og:image", content: "/og.png" },
  ];
};

export default function Index() {
  return <main />;
}
`;
  assert.match(editRemixRoute(route, "title", "Tools").source, /\{ title: "Tools" \}/);
  const described = editRemixRoute(route, "description", "Free tools.");
  assert.match(
    described.source,
    /\{ property: "og:image", content: "\/og\.png" \},\n {4}\{ name: "description", content: "Free tools\." \},\n {2}\];/
  );
  const canonical = editRemixRoute(route, "canonical", `${ORIGIN}/`);
  assert.match(canonical.source, /\{ tagName: "link", rel: "canonical", href: "https:\/\/tools\.example\/" \}/);
  assert.match(editRemixRoute(route, "jsonLd", JSON_LD).source, /\{ "script:ld\+json": \{"@context"/);

  const arrow = `export const meta = () => [{ title: "Home" }];\n`;
  assert.equal(
    editRemixRoute(arrow, "description", "x").source,
    `export const meta = () => [{ title: "Home" }, { name: "description", content: "x" }];\n`
  );

  const bare = `export default function About() {\n  return <main />;\n}\n`;
  const rootWithMeta = `export const meta = () => [{ title: "Tools" }];\n`;
  const refused = editRemixRoute(bare, "description", "x", {
    read: (path) => (path === "app/root.tsx" ? rootWithMeta : undefined)
  });
  assert.match(refused.reason, /root route exports meta/);
  assert.match(
    editRemixRoute(bare, "description", "x", { read: () => undefined }).source,
    /^export const meta = \(\) => \[\n {2}\{ name: "description", content: "x" \},\n\];/
  );
});

test("React Router 7 routes come from app/routes.ts", () => {
  const files = {
    "package.json": JSON.stringify({ dependencies: { "react-router": "7.6.0" } }),
    "app/root.tsx": "export default function App() { return null; }\n",
    "app/routes.ts":
      'import { index, route } from "@react-router/dev/routes";\nexport default [index("routes/home.tsx"), route("about", "routes/about-page.tsx")];\n',
    "app/routes/home.tsx": `export const meta = () => [{ title: "Home" }];\n`,
    "app/routes/about-page.tsx": `export const meta = () => [{ title: "About" }];\n`
  };
  const result = plan(files, [op("title", "About the library", "/about")]);
  assert.deepEqual(result.skipped, []);
  assert.equal(result.edits[0].path, "app/routes/about-page.tsx");
  assert.match(result.edits[0].content, /title: "About the library"/);
});

test("React Router 7 routes nested under prefix() or a parent route keep the parent's path", () => {
  const files = {
    "package.json": JSON.stringify({ dependencies: { "react-router": "7.6.0" } }),
    "app/root.tsx": "export default function App() { return null; }\n",
    "app/routes.ts": [
      'import { index, layout, prefix, route } from "@react-router/dev/routes";',
      "export default [",
      '  layout("layouts/main.tsx", [route("about", "routes/about.tsx")]),',
      '  route("blog", "routes/blog-layout.tsx", [index("routes/blog-index.tsx")]),',
      '  ...prefix("company", [route("team", "routes/team.tsx")]),',
      '  route("users/:id", "routes/user.tsx", [route("edit", "routes/edit.tsx")])',
      "];",
      ""
    ].join("\n"),
    "app/routes/about.tsx": `export const meta = () => [{ title: "About" }];\n`,
    "app/routes/blog-index.tsx": `export const meta = () => [{ title: "Blog" }];\n`,
    "app/routes/team.tsx": `export const meta = () => [{ title: "Team" }];\n`,
    "app/routes/edit.tsx": `export const meta = () => [{ title: "Edit" }];\n`
  };
  const home = plan(files, [op("title", "Home")]);
  assert.deepEqual(home.edits, []);
  assert.match(home.skipped[0].reason, /No template/);
  const team = plan(files, [op("title", "Our team", "/team")]);
  assert.deepEqual(team.edits, []);
  const edit = plan(files, [op("title", "Edit", "/edit")]);
  assert.deepEqual(edit.edits, []);

  const nested = plan(files, [
    op("title", "The blog", "/blog"),
    op("title", "Our team", "/company/team"),
    op("title", "About us", "/about")
  ]);
  assert.deepEqual(nested.skipped, []);
  assert.deepEqual(
    nested.edits.map((edit) => edit.path),
    ["app/routes/blog-index.tsx", "app/routes/team.tsx", "app/routes/about.tsx"]
  );
});

test("Vite SPA: the root route can change index.html, other routes are refused with the prerender advice", () => {
  const index = `<!doctype html>\n<html lang="en">\n  <head>\n    <title>Lovable App</title>\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n`;
  const files = { "package.json": JSON.stringify({ devDependencies: { vite: "5.4.0" } }), "index.html": index };
  const root = plan(files, [op("title", "Northglen Tool Library"), op("canonical", `${ORIGIN}/`)]);
  assert.match(root.edits[0].content, /<title>Northglen Tool Library<\/title>/);
  assert.match(root.skipped[0].reason, /same on every route/);
  const about = plan(files, [op("description", "About us.", "/about")]);
  assert.match(about.skipped[0].reason, /prerendering or server rendering/);
  assert.match(editHtml(index, "title", "x").reason, /app shell/);
});

test("the llms.txt describedby link goes in the shared head of each framework", () => {
  const link = { pageUrl: `${ORIGIN}/`, key: "describedby", value: "/llms.txt" };
  const layout = `export default function RootLayout({ children }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n`;
  const next = plan(
    {
      "package.json": JSON.stringify({ dependencies: { next: "15.0.0" } }),
      "app/layout.tsx": layout,
      "app/page.tsx": ""
    },
    [],
    { siteLinks: [link] }
  );
  assert.equal(next.edits[0].path, "app/layout.tsx");
  assert.match(
    next.edits[0].content,
    /<html lang="en">\n {6}<head>\n {8}<link rel="describedby" href="\/llms\.txt" type="text\/plain" \/>\n {6}<\/head>\n {6}<body>/
  );

  const doc = `import { Html, Head, Main, NextScript } from "next/document";\nexport default function Document() {\n  return (\n    <Html>\n      <Head />\n      <body><Main /><NextScript /></body>\n    </Html>\n  );\n}\n`;
  assert.match(
    editJsxHead(doc, "describedby", "/llms.txt", "Head").source,
    /<Head>\n {8}<link rel="describedby" href="\/llms\.txt" type="text\/plain" \/>\n {6}<\/Head>/
  );

  const svelte = plan(
    {
      "package.json": JSON.stringify({ devDependencies: { "@sveltejs/kit": "2.0.0" } }),
      "src/app.html":
        "<!doctype html>\n<html>\n  <head>\n    %sveltekit.head%\n  </head>\n  <body>%sveltekit.body%</body>\n</html>\n",
      "src/routes/+page.svelte": "<main />\n"
    },
    [],
    { siteLinks: [link] }
  );
  assert.equal(svelte.edits[0].path, "src/app.html");
  assert.match(
    svelte.edits[0].content,
    /%sveltekit\.head%\n {4}<link rel="describedby" href="\/llms\.txt" type="text\/plain">/
  );

  const none = plan({ "package.json": JSON.stringify({ dependencies: { gatsby: "5.0.0" } }) }, [], {
    siteLinks: [link]
  });
  assert.match(none.skipped[0].reason, /^Add <link rel="describedby" href="\/llms\.txt" type="text\/plain">/);
  assert.equal(none.skipped[0].label, "llms.txt link");
});

test("a fix pull request that places llms.txt also links it from the site head", () => {
  const report = {
    url: `${ORIGIN}/`,
    origin: ORIGIN,
    findings: [],
    repairPlan: [],
    llmsTxt: { ok: false, status: 404 }
  };
  const index =
    "<!doctype html>\n<html>\n  <head>\n    <title>Tools</title>\n  </head>\n  <body><h1>Tools</h1></body>\n</html>\n";
  const pr = planFixPullRequest(report, {
    paths: ["index.html"],
    packageJson: null,
    templates: new Map([["index.html", index]]),
    ops: [],
    truncated: false,
    reportUrl: ""
  });
  assert.deepEqual(pr.live, ["llms.txt"]);
  const edit = pr.files.find((file) => file.path === "index.html");
  assert.match(edit.content, /<link rel="describedby" href="\/llms\.txt" type="text\/plain">/);
  assert.match(pr.body, /`index\.html`: sets the llms\.txt link/);
});

test("templatePathsToRead asks for the files the new editors need", () => {
  const paths = templatePathsToRead([op("title", "x")], {
    paths: ["package.json", "src/pages/index.astro", "src/layouts/Base.astro", "src/components/Card.astro"],
    packageJson: { dependencies: { astro: "5.0.0" } }
  });
  assert.deepEqual(paths.sort(), ["src/components/Card.astro", "src/layouts/Base.astro", "src/pages/index.astro"]);
});

test("a page title is left alone when a layout's title template would add to it", () => {
  const nextPackage = JSON.stringify({ dependencies: { next: "15.0.0" } });
  const page = `export const metadata = {\n  title: "Post",\n  description: "A post.",\n};\n\nexport default function Page() {\n  return <main />;\n}\n`;
  const plainLayout = `export const metadata = { title: "Tools" };\n\nexport default function RootLayout({ children }) {\n  return <html><body>{children}</body></html>;\n}\n`;
  const templateLayout = `export const metadata = {\n  title: { template: "%s | Blog", default: "Blog" },\n};\n\nexport default function BlogLayout({ children }) {\n  return children;\n}\n`;
  const files = {
    "package.json": nextPackage,
    "app/layout.tsx": plainLayout,
    "app/blog/layout.tsx": templateLayout,
    "app/blog/post/page.tsx": page,
    "app/about/page.tsx": page
  };
  assert.deepEqual(
    templatePathsToRead([op("title", "x", "/blog/post")], {
      paths: Object.keys(files),
      packageJson: JSON.parse(nextPackage)
    }).sort(),
    ["app/blog/layout.tsx", "app/blog/post/page.tsx", "app/layout.tsx"]
  );
  const blog = plan(files, [
    op("title", "Borrowing tools | Blog", "/blog/post"),
    op("description", "How to borrow.", "/blog/post")
  ]);
  assert.match(blog.skipped[0].reason, /app\/blog\/layout\.tsx adds to every page's title with title\.template/);
  assert.equal(blog.skipped.length, 1);
  assert.match(blog.edits[0].content, /description: "How to borrow\."/);
  assert.match(blog.edits[0].content, /title: "Post"/);
  const about = plan(files, [op("title", "About the library", "/about")]);
  assert.deepEqual(about.skipped, []);
  assert.match(about.edits[0].content, /title: "About the library"/);

  const nuxtFiles = {
    "package.json": JSON.stringify({ dependencies: { nuxt: "3.12.0" } }),
    "app.vue": `<script setup>\nuseHead({ titleTemplate: "%s - Tools" });\n</script>\n\n<template>\n  <NuxtPage />\n</template>\n`,
    "pages/about.vue": `<script setup>\nuseSeoMeta({ title: "About" });\n</script>\n\n<template>\n  <main />\n</template>\n`
  };
  const nuxt = plan(nuxtFiles, [op("title", "About - Tools", "/about"), op("description", "About us.", "/about")]);
  assert.match(nuxt.skipped[0].reason, /app\.vue sets a titleTemplate/);
  assert.equal(nuxt.skipped.length, 1);
  assert.match(nuxt.edits[0].content, /description: "About us\."/);
});
