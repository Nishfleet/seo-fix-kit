const LEAD =
  "Northglen Tool Library lends drills, sanders and stud finders to anyone who lives in Northglen, six days a week.";
const MORE =
  "Members pay nothing to join. Every tool is checked and cleaned after it comes back, so it works the first time you switch it on. Volunteers show you how to use anything you borrow, and the workshop at the back is free to use during opening hours. ";
const TEXT = `${LEAD} ${MORE.repeat(6)}`.trim();
const H1 = "Borrow tools from the Northglen Tool Library";
const BODY_HTML = `<main><h1>${H1}</h1><p>${LEAD}</p><p>${MORE.repeat(6).trim()}</p><p><a href="/">Back to the library home page</a></p></main>`;
const JSX_BODY = `<main>
        <h1>${H1}</h1>
        <p>${LEAD}</p>
        <p>${MORE.repeat(6).trim()}</p>
        <p><a href="/">Back to the library home page</a></p>
      </main>`;
const TITLE = "Northglen Tool Library | Borrow tools without buying them";
const DESCRIPTION =
  "Borrow drills, sanders and stud finders for free from the Northglen Tool Library, open six days a week.";
const LONG_TITLE =
  "Northglen Tool Library | Borrow drills, sanders, stud finders, saws and ladders for free, six days a week";
const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Library",
  name: "Northglen Tool Library",
  url: "__ORIGIN__/"
});
const HEAD_BASE = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
const ICONS =
  '<link rel="icon" href="/favicon.svg"><link rel="apple-touch-icon" href="/favicon.svg"><meta property="og:image" content="__ORIGIN__/og.svg"><meta name="twitter:image" content="__ORIGIN__/og.svg">';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630"/></svg>';
const assets = (dir) => ({ [`${dir}favicon.svg`]: SVG, [`${dir}og.svg`]: SVG });

function htmlPage({ title = TITLE, description = DESCRIPTION, canonical = "__ORIGIN__/", jsonLd = JSON_LD } = {}) {
  return [
    '<!doctype html><html lang="en"><head>',
    HEAD_BASE,
    title === null ? "" : `<title>${title}</title>`,
    description === null ? "" : `<meta name="description" content="${description}">`,
    canonical === null ? "" : `<link rel="canonical" href="${canonical}">`,
    ICONS,
    jsonLd === null ? "" : `<script type="application/ld+json">${jsonLd}</script>`,
    `</head><body>${BODY_HTML}</body></html>`
  ].join("");
}

const html = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    files: { "index.html": htmlPage({ description: null }) }
  },
  {
    name: "missing canonical",
    defect: /^Missing canonical URL/,
    files: { "index.html": htmlPage({ canonical: null }) }
  },
  { name: "weak title", defect: /^Missing or weak title/, files: { "index.html": htmlPage({ title: "Home" }) } },
  { name: "long title", defect: /^Long title/, files: { "index.html": htmlPage({ title: LONG_TITLE }) } },
  {
    name: "no structured data",
    defect: /^Structured data opportunity/,
    files: { "index.html": htmlPage({ jsonLd: null }) }
  },
  {
    name: "robots.txt missing",
    defect: /^Robots\.txt not found/,
    files: { "index.html": htmlPage(), "robots.txt": null }
  }
].map((item) => ({ ...item, framework: "html", files: { ...assets(""), ...item.files } }));

const NEXT_PACKAGE = JSON.stringify({ dependencies: { next: "15.5.0", react: "19.2.0", "react-dom": "19.2.0" } });

function nextLayout({ template = true } = {}) {
  return `import type { Metadata } from "next";

export const metadata: Metadata = {
  metadataBase: new URL("__ORIGIN__"),
  title: ${template ? '{ default: "Northglen Tool Library", template: "%s | Northglen Tool Library" }' : '"Northglen Tool Library"'},
  icons: { icon: "/favicon.svg", apple: "/favicon.svg" },
  openGraph: { images: ["/og.svg"] }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;
}

function nextPage(metadata, { jsonLd = true } = {}) {
  return `import type { Metadata } from "next";

export const metadata: Metadata = ${metadata};

export default function Page() {
  return (
    <>
      ${jsonLd ? `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ${JSON.stringify(JSON_LD)} }} />` : ""}
      ${JSX_BODY}
    </>
  );
}
`;
}

const nextIcons = { ...assets("public/") };
const nextApp = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    files: {
      "app/page.tsx": nextPage('{\n  title: "Borrow tools without buying them",\n  alternates: { canonical: "/" }\n}')
    }
  },
  {
    name: "missing canonical",
    defect: /^Missing canonical URL/,
    files: {
      "app/page.tsx": nextPage(`{\n  title: "Borrow tools without buying them",\n  description: "${DESCRIPTION}"\n}`)
    }
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    layout: { template: false },
    files: {
      "app/page.tsx": nextPage(
        `{\n  title: "Home",\n  description: "${DESCRIPTION}",\n  alternates: { canonical: "/" }\n}`
      )
    }
  },
  {
    name: "no structured data",
    defect: /^Structured data opportunity/,
    files: {
      "app/page.tsx": nextPage(
        `{\n  title: "Borrow tools without buying them",\n  description: "${DESCRIPTION}",\n  alternates: { canonical: "/" }\n}`,
        { jsonLd: false }
      )
    }
  }
].map((item) => ({
  ...item,
  framework: "next-app",
  files: { "package.json": NEXT_PACKAGE, "app/layout.tsx": nextLayout(item.layout), ...nextIcons, ...item.files }
}));

function nextPagesPage(head, { jsonLd = true } = {}) {
  return `import Head from "next/head";

export default function Home() {
  return (
    <>
      <Head>
${head}
        <link rel="icon" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/favicon.svg" />
        <meta property="og:image" content="__ORIGIN__/og.svg" />
        <meta name="twitter:image" content="__ORIGIN__/og.svg" />
      </Head>
      ${jsonLd ? `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ${JSON.stringify(JSON_LD)} }} />` : ""}
      ${JSX_BODY}
    </>
  );
}
`;
}

const DOCUMENT = `import { Html, Head, Main, NextScript } from "next/document";

export default function Document() {
  return (
    <Html lang="en">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
`;

const nextPages = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    head: `        <title>${TITLE}</title>\n        <link rel="canonical" href="__ORIGIN__/" />`
  },
  {
    name: "missing canonical",
    defect: /^Missing canonical URL/,
    head: `        <title>${TITLE}</title>\n        <meta name="description" content="${DESCRIPTION}" />`
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    head: `        <title>Home</title>\n        <meta name="description" content="${DESCRIPTION}" />\n        <link rel="canonical" href="__ORIGIN__/" />`
  }
].map(({ head, ...item }) => ({
  ...item,
  framework: "next-pages",
  files: {
    "package.json": NEXT_PACKAGE,
    "pages/_document.tsx": DOCUMENT,
    "pages/index.tsx": nextPagesPage(head),
    ...nextIcons
  }
}));

nextPages.push({
  name: "missing meta description (page has no <Head>)",
  defect: /^Missing meta description/,
  framework: "next-pages",
  files: {
    "package.json": NEXT_PACKAGE,
    "pages/_document.tsx": DOCUMENT,
    "pages/index.tsx": `export default function Home() {\n  return (\n    ${JSX_BODY}\n  );\n}\n`,
    ...nextIcons
  }
});

const NUXT_PACKAGE = JSON.stringify({ dependencies: { nuxt: "3.17.0", vue: "3.5.0" } });
const NUXT_CONFIG = `export default defineNuxtConfig({
  app: {
    head: {
      htmlAttrs: { lang: "en" },
      link: [
        { rel: "icon", href: "/favicon.svg" },
        { rel: "apple-touch-icon", href: "/favicon.svg" }
      ],
      meta: [
        { property: "og:image", content: "__ORIGIN__/og.svg" },
        { name: "twitter:image", content: "__ORIGIN__/og.svg" }
      ],
      script: [{ type: "application/ld+json", innerHTML: ${JSON.stringify(JSON_LD)} }]
    }
  }
});
`;

function nuxtPage(setup) {
  return `<script setup lang="ts">
${setup}
</script>

<template>
  ${JSX_BODY.replace('<a href="/">', '<NuxtLink to="/">').replace("</a>", "</NuxtLink>")}
</template>
`;
}

const nuxt = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    setup: `useSeoMeta({\n  title: "${TITLE}"\n});\n\nuseHead({\n  link: [{ rel: "canonical", href: "__ORIGIN__/" }]\n});`
  },
  {
    name: "missing canonical",
    defect: /^Missing canonical URL/,
    setup: `useSeoMeta({\n  title: "${TITLE}",\n  description: "${DESCRIPTION}"\n});`
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    setup: `useSeoMeta({\n  title: "Home",\n  description: "${DESCRIPTION}"\n});\n\nuseHead({\n  link: [{ rel: "canonical", href: "__ORIGIN__/" }]\n});`
  },
  {
    name: "missing meta description (page has no script)",
    defect: /^Missing meta description/,
    setup: null
  }
].map(({ setup, ...item }) => ({
  ...item,
  framework: "nuxt",
  files: {
    "package.json": NUXT_PACKAGE,
    "nuxt.config.ts": NUXT_CONFIG,
    "pages/index.vue": setup === null ? nuxtPage("").replace(/^<script[\s\S]*?<\/script>\n\n/, "") : nuxtPage(setup),
    ...nextIcons
  }
}));

const SVELTE_PACKAGE = JSON.stringify({ devDependencies: { "@sveltejs/kit": "2.20.0", svelte: "5.25.0" } });
const APP_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <link rel="icon" href="%sveltekit.assets%/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    %sveltekit.head%
  </head>
  <body data-sveltekit-preload-data="hover">
    <div style="display: contents">%sveltekit.body%</div>
  </body>
</html>
`;

function sveltePage(head, { jsonLd = true } = {}) {
  return `<script lang="ts">
  let year = 2026;
</script>

<svelte:head>
${head}
  <link rel="apple-touch-icon" href="/favicon.svg" />
  <meta property="og:image" content="__ORIGIN__/og.svg" />
  <meta name="twitter:image" content="__ORIGIN__/og.svg" />
${jsonLd ? `  {@html ${JSON.stringify(`<script type="application/ld+json">${JSON_LD}</script>`)}}` : ""}
</svelte:head>

${JSX_BODY}
`;
}

const sveltekit = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    head: `  <title>${TITLE}</title>\n  <link rel="canonical" href="__ORIGIN__/" />`
  },
  {
    name: "missing canonical",
    defect: /^Missing canonical URL/,
    head: `  <title>${TITLE}</title>\n  <meta name="description" content="${DESCRIPTION}" />`
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    head: `  <title>Home</title>\n  <meta name="description" content="${DESCRIPTION}" />\n  <link rel="canonical" href="__ORIGIN__/" />`
  },
  {
    name: "no structured data",
    defect: /^Structured data opportunity/,
    jsonLd: false,
    head: `  <title>${TITLE}</title>\n  <meta name="description" content="${DESCRIPTION}" />\n  <link rel="canonical" href="__ORIGIN__/" />`
  }
].map(({ head, jsonLd, ...item }) => ({
  ...item,
  framework: "sveltekit",
  files: {
    "package.json": SVELTE_PACKAGE,
    "src/app.html": APP_HTML,
    "src/routes/+page.svelte": sveltePage(head, { jsonLd }),
    ...assets("static/")
  }
}));

const ASTRO_PACKAGE = JSON.stringify({ dependencies: { astro: "5.7.0" } });
const ASTRO_LAYOUT = `---
interface Props {
  title: string;
  description?: string;
  canonical?: string;
}

const { title, description, canonical } = Astro.props;
---

<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
    {description && <meta name="description" content={description} />}
    {canonical && <link rel="canonical" href={canonical} />}
    <link rel="icon" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/favicon.svg" />
    <meta property="og:image" content="__ORIGIN__/og.svg" />
    <meta name="twitter:image" content="__ORIGIN__/og.svg" />
    <script type="application/ld+json" set:html={${JSON.stringify(JSON_LD)}} />
  </head>
  <body>
    <slot />
  </body>
</html>
`;

function astroLayoutPage(props) {
  return `---
import Layout from "../layouts/Layout.astro";
---

<Layout ${props}>
  ${JSX_BODY}
</Layout>
`;
}

const astro = [
  {
    name: "missing meta description (layout prop)",
    defect: /^Missing meta description/,
    files: { "src/pages/index.astro": astroLayoutPage(`title="${TITLE}" canonical="__ORIGIN__/"`) }
  },
  {
    name: "missing canonical (layout prop)",
    defect: /^Missing canonical URL/,
    files: { "src/pages/index.astro": astroLayoutPage(`title="${TITLE}" description="${DESCRIPTION}"`) }
  },
  {
    name: "weak title (layout prop)",
    defect: /^Missing or weak title/,
    files: {
      "src/pages/index.astro": astroLayoutPage(`title="Home" description="${DESCRIPTION}" canonical="__ORIGIN__/"`)
    }
  },
  {
    name: "missing meta description (page owns its head)",
    defect: /^Missing meta description/,
    files: { "src/pages/index.astro": `---\nconst year = 2026;\n---\n\n${htmlPage({ description: null })}\n` }
  }
].map((item) => ({
  ...item,
  framework: "astro",
  files: {
    "package.json": ASTRO_PACKAGE,
    "src/layouts/Layout.astro": ASTRO_LAYOUT,
    ...assets("public/"),
    ...item.files
  }
}));

function remixRoot(pkg) {
  return `import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "${pkg}";

export const links = () => [{ rel: "icon", href: "/favicon.svg" }];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/favicon.svg" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
`;
}

function remixRoute(meta, pkg) {
  return `import type { MetaFunction } from "${pkg}";

export const meta: MetaFunction = () => {
  return [
${meta}
    { property: "og:image", content: "__ORIGIN__/og.svg" },
    { name: "twitter:image", content: "__ORIGIN__/og.svg" },
    { "script:ld+json": ${JSON_LD} }
  ];
};

export default function Index() {
  return (
    ${JSX_BODY}
  );
}
`;
}

const REMIX_CASES = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    meta: `    { title: "${TITLE}" },\n    { tagName: "link", rel: "canonical", href: "__ORIGIN__/" },`
  },
  {
    name: "missing canonical",
    defect: /^Missing canonical URL/,
    meta: `    { title: "${TITLE}" },\n    { name: "description", content: "${DESCRIPTION}" },`
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    meta: `    { title: "Home" },\n    { name: "description", content: "${DESCRIPTION}" },\n    { tagName: "link", rel: "canonical", href: "__ORIGIN__/" },`
  }
];

const remix = [
  ...REMIX_CASES,
  {
    name: "missing meta description (route has no meta export)",
    defect: /^Missing meta description/,
    meta: null
  }
].map(({ meta, ...item }) => ({
  ...item,
  framework: "remix",
  files: {
    "package.json": JSON.stringify({ dependencies: { "@remix-run/react": "2.16.0", "@remix-run/node": "2.16.0" } }),
    "app/root.tsx": remixRoot("@remix-run/react"),
    "app/routes/_index.tsx":
      meta === null
        ? `export default function Index() {\n  return (\n    ${JSX_BODY}\n  );\n}\n`
        : remixRoute(meta, "@remix-run/react"),
    ...assets("public/")
  }
}));

const reactRouter = REMIX_CASES.map(({ meta, ...item }) => ({
  ...item,
  framework: "react-router",
  files: {
    "package.json": JSON.stringify({ dependencies: { "react-router": "7.6.0", "@react-router/node": "7.6.0" } }),
    "app/root.tsx": remixRoot("react-router"),
    "app/routes.ts": `import { type RouteConfig, index } from "@react-router/dev/routes";\n\nexport default [index("routes/home.tsx")] satisfies RouteConfig;\n`,
    "app/routes/home.tsx": remixRoute(meta, "react-router"),
    ...assets("public/")
  }
}));

const VITE_PACKAGE = JSON.stringify({
  dependencies: { react: "18.3.1", "react-dom": "18.3.1", "react-router-dom": "6.30.0" },
  devDependencies: { vite: "5.4.19", "@vitejs/plugin-react-swc": "3.9.0" }
});

function viteIndex({ title = TITLE, description = DESCRIPTION } = {}) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
${description === null ? "" : `    <meta name="description" content="${description}" />\n`}    <meta property="og:image" content="__ORIGIN__/og.svg" />
    <meta name="twitter:image" content="__ORIGIN__/og.svg" />
    <script type="application/ld+json">${JSON_LD}</script>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
}

const viteApp = `import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Index />} />
      </Routes>
    </BrowserRouter>
  );
}
`;

const viteSpa = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    files: { "index.html": viteIndex({ description: null }) }
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    files: { "index.html": viteIndex({ title: "Lovable App" }) }
  },
  {
    name: "content only rendered by JavaScript",
    defect: /^AI Answer Readiness: page text needs JavaScript/,
    files: { "index.html": viteIndex() }
  },
  {
    name: "missing meta description on a client-side route",
    defect: /^Missing meta description/,
    route: "/about",
    files: { "index.html": viteIndex({ description: null }) }
  }
].map((item) => ({
  ...item,
  framework: "vite-spa",
  files: {
    "package.json": VITE_PACKAGE,
    "src/main.tsx":
      'import { createRoot } from "react-dom/client";\nimport App from "./App";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
    "src/App.tsx": viteApp,
    "src/pages/Index.tsx": `export default function Index() {\n  return (\n    ${JSX_BODY}\n  );\n}\n`,
    ...assets("public/"),
    ...item.files
  }
}));

const wordpress = [
  {
    name: "missing meta description",
    defect: /^Missing meta description/,
    setup: (posts) => {
      posts[11].title = "Borrow tools without buying them";
      posts[11].content = BODY_HTML;
    }
  },
  {
    name: "weak title",
    defect: /^Missing or weak title/,
    setup: (posts) => {
      posts[11].title = "Home";
      posts[11].content = BODY_HTML;
      posts[11].fields.description = DESCRIPTION;
    }
  },
  {
    name: "no structured data",
    defect: /^Structured data opportunity/,
    setup: (posts) => {
      posts[11].title = "Borrow tools without buying them";
      posts[11].content = BODY_HTML;
      posts[11].fields.description = DESCRIPTION;
    }
  }
].map((item) => ({ ...item, framework: "wordpress" }));

export const CASES = [
  ...html,
  ...nextApp,
  ...nextPages,
  ...nuxt,
  ...sveltekit,
  ...astro,
  ...remix,
  ...reactRouter,
  ...viteSpa,
  ...wordpress
];

export const TEXT_SAMPLE = TEXT;
