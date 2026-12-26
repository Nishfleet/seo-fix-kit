const TOPICS = [
  { topic: "js-content", pattern: /needs JavaScript|rendered by JavaScript|empty page|links need JavaScript/i },
  { topic: "social", pattern: /open graph|og:|social preview|twitter card|share image/i },
  { topic: "title", pattern: /\btitle\b/i },
  { topic: "description", pattern: /meta description/i },
  { topic: "canonical", pattern: /canonical/i },
  { topic: "robots-meta", pattern: /noindex|robots meta|x-robots/i },
  { topic: "hreflang", pattern: /hreflang/i },
  { topic: "schema", pattern: /structured data|schema|json-ld|rich result/i },
  { topic: "h1", pattern: /\bH1\b/ },
  { topic: "alt", pattern: /\balt\b/i },
  { topic: "lcp-image", pattern: /LCP|largest contentful|lazy-load/i },
  { topic: "lang", pattern: /language missing|html lang/i },
  { topic: "llms", pattern: /llms\.txt/i },
  { topic: "robots-txt", pattern: /robots\.txt|AI crawler|GPTBot|ClaudeBot|crawler/i },
  { topic: "sitemap", pattern: /sitemap/i }
];

export function fixTopic(title = "") {
  return TOPICS.find(({ pattern }) => pattern.test(String(title)))?.topic || "";
}

/** @typedef {{ head: string, schema: string, body: string, jsContent: string, files: Record<string, string> }} FrameworkGuide */
const HEAD_TOPICS = new Set(["title", "description", "canonical", "robots-meta", "hreflang", "social", "lang"]);

/** @type {Record<string, FrameworkGuide>} */
const GUIDES = {
  "next-app": {
    head: "Set it in the route's `export const metadata` (or `generateMetadata` when it depends on data) in app/**/page.tsx; site-wide defaults go in app/layout.tsx. Use `alternates.canonical`, `alternates.languages`, `openGraph` and `robots`, not hand-written <meta> tags.",
    schema:
      'Render `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />` in the page component (a server component).',
    body: "Change the server component that renders the page. Keep the text out of 'use client' components that fetch it in useEffect.",
    jsContent:
      "Fetch the data in the server component (or with `fetch` in generateStaticParams/ISR) so it is in the HTML; don't load it in a client component's useEffect.",
    files: {
      "robots-txt": "app/robots.ts or public/robots.txt",
      sitemap: "app/sitemap.ts",
      llms: "public/llms.txt"
    }
  },
  "next-pages": {
    head: "Set it inside `<Head>` from next/head in the page (pages/**/*.tsx); site-wide tags go in pages/_app.tsx or pages/_document.tsx. Give repeated tags a `key` so the page's tag replaces the default.",
    schema:
      'Render `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />` inside the page\'s <Head>.',
    body: "Change the page component, with its data from getStaticProps or getServerSideProps.",
    jsContent: "Load the content in getStaticProps or getServerSideProps so it is in the HTML, not in useEffect.",
    files: { "robots-txt": "public/robots.txt", sitemap: "public/sitemap.xml or next-sitemap", llms: "public/llms.txt" }
  },
  nuxt: {
    head: "Set it with `useSeoMeta({ ... })` (title, description, ogTitle, ogImage...) or `useHead({ link: [...] })` for canonical and hreflang in the page's <script setup> (pages/**/*.vue); site-wide defaults go in nuxt.config `app.head` or app.vue.",
    schema:
      "Add `useHead({ script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(data) }] })` in the page.",
    body: "Change the page component in pages/; keep server-side rendering on (`ssr: true`).",
    jsContent:
      "Load the content with `useFetch`/`useAsyncData` (they run on the server), keep `ssr: true`, and don't wrap it in <ClientOnly>.",
    files: { "robots-txt": "public/robots.txt or @nuxtjs/robots", sitemap: "@nuxtjs/sitemap", llms: "public/llms.txt" }
  },
  sveltekit: {
    head: "Set it inside `<svelte:head>` in the route's +page.svelte (data from +page.server.ts `load`); site-wide tags go in src/app.html or +layout.svelte. Don't set the same tag in both, or the HTML gets two.",
    schema:
      "Add `{@html '<script type=\"application/ld+json\">' + JSON.stringify(data) + '<\\/script>'}` inside <svelte:head>.",
    body: "Change the route's +page.svelte.",
    jsContent:
      "Load the content in +page.server.ts or +page.ts `load` (it runs on the server), and keep `export const ssr = true` (add `prerender = true` for static pages).",
    files: {
      "robots-txt": "static/robots.txt",
      sitemap: "src/routes/sitemap.xml/+server.ts",
      llms: "static/llms.txt"
    }
  },
  astro: {
    head: 'Set it in the <head> of the layout in src/layouts/ and pass the page\'s value as a prop from src/pages/**/*.astro (for example <Layout title="..." description="...">).',
    schema:
      'Add `<script type="application/ld+json" set:html={JSON.stringify(data)} />` in the page or the layout\'s <head>.',
    body: "Change the .astro page or component; Astro renders it to HTML at build time.",
    jsContent:
      "Render the content in .astro components or framework components without `client:only`; `client:load` still server-renders the HTML.",
    files: { "robots-txt": "public/robots.txt", sitemap: "@astrojs/sitemap", llms: "public/llms.txt" }
  },
  remix: {
    head: "Return it from the route's `export const meta` in app/routes/*.tsx ({ title }, { name: 'description', content }, { tagName: 'link', rel: 'canonical', href }). A route's meta replaces its parent's, so spread `matches` when the root sets defaults. Site-wide tags go in app/root.tsx.",
    schema: "Add `{ 'script:ld+json': data }` to the route's meta array.",
    body: "Change the route component, with its data from the route `loader`.",
    jsContent: "Load the content in the route `loader` so it is in the server-rendered HTML, not in useEffect.",
    files: {
      "robots-txt": "public/robots.txt",
      sitemap: "a resource route app/routes/sitemap[.]xml.tsx",
      llms: "public/llms.txt"
    }
  },
  "vite-spa": {
    head: "This is a client-rendered single-page app: index.html is the only HTML a crawler gets, for every route. Put the site-wide title, description and share tags in index.html. Per-route tags need prerendering (for example vite-plugin-prerender or a static export), or a move to a server-rendered framework; react-helmet only changes tags after JavaScript runs.",
    schema: 'Add a <script type="application/ld+json"> to index.html for the home page.',
    body: "Change the route component in src/pages/, and prerender the route so its text is in the HTML.",
    jsContent:
      "Crawlers that don't run JavaScript see an empty #root. Prerender the routes at build time (vite-plugin-prerender, react-snap, or a static export) or move to a server-rendered framework; adding more text to components does not fix this.",
    files: { "robots-txt": "public/robots.txt", sitemap: "public/sitemap.xml", llms: "public/llms.txt" }
  },
  wordpress: {
    head: "Set it per post or page in the SEO plugin's fields (Yoast SEO or Rank Math, in the editor sidebar), not by editing the theme's header.php.",
    schema:
      "Use the SEO plugin's Schema settings for the post type; add custom JSON-LD with a code snippets plugin only for types it doesn't cover.",
    body: "Edit the post or page in the block editor.",
    jsContent:
      "Check for a page builder block or plugin that loads the content with JavaScript, and use a server-rendered block instead.",
    files: {
      "robots-txt": "the SEO plugin's robots.txt editor",
      sitemap: "the SEO plugin's XML sitemap",
      llms: "a plugin or the web root"
    }
  },
  shopify: {
    head: "Set titles and descriptions per product, collection and page in the admin under 'Search engine listing'. Site-wide head tags live in layout/theme.liquid (or a snippet it renders, such as snippets/meta-tags.liquid).",
    schema:
      "Use `{{ product | structured_data }}` in the product section, or a JSON-LD snippet rendered from the section; never hard-code prices or reviews.",
    body: "Edit the section or template in the theme editor (Online Store > Themes > Edit code).",
    jsContent: "Render the content in Liquid sections instead of an app block that loads it with JavaScript.",
    files: {
      "robots-txt": "templates/robots.txt.liquid",
      sitemap: "Shopify's automatic /sitemap.xml",
      llms: "a theme page or app"
    }
  },
  webflow: {
    head: "Set it in Page settings > SEO settings and Open Graph settings; CMS template pages bind these to collection fields. Site-wide tags go in Site settings > Custom code > Head code.",
    schema: "Add JSON-LD in the page's custom code (Before </head>), using CMS field bindings on template pages.",
    body: "Edit the page in the Designer.",
    jsContent: "Avoid loading the content with an embed script; use native Webflow elements or CMS bindings.",
    files: {
      "robots-txt": "Site settings > SEO > robots.txt",
      sitemap: "Site settings > SEO > auto-generate sitemap",
      llms: "a hosted file"
    }
  },
  html: {
    head: "Edit the page's own HTML file and set the tag inside its <head>.",
    schema: 'Add a <script type="application/ld+json"> block inside the page\'s <head>.',
    body: "Edit the page's HTML file.",
    jsContent: "Put the text in the HTML file instead of injecting it with a script.",
    files: {
      "robots-txt": "robots.txt at the web root",
      sitemap: "sitemap.xml at the web root",
      llms: "llms.txt at the web root"
    }
  }
};

/** @type {Record<string, string>} */
const FAMILY_GUIDE = { next: "next-app", remix: "remix", "static-site": "html" };

/** @param {{ id: string, family: string, name?: string } | null | undefined} framework */
export function frameworkGuide(framework) {
  if (!framework) return null;
  const id = GUIDES[framework.id]
    ? framework.id
    : framework.id === "react-router"
      ? "remix"
      : FAMILY_GUIDE[framework.family] || framework.family;
  const guide = GUIDES[id];
  return guide ? { id, name: framework.name || id, ...guide } : null;
}

/** @param {string} topic @param {FrameworkGuide | null | undefined} guide */
export function whereToFix(topic, guide) {
  if (!guide || !topic) return "";
  if (HEAD_TOPICS.has(topic)) return guide.head;
  if (topic === "schema") return guide.schema;
  if (topic === "js-content") return guide.jsContent;
  if (guide.files[topic]) return `Put it in ${guide.files[topic]}.`;
  if (["h1", "alt", "lcp-image"].includes(topic)) return guide.body;
  return "";
}

/** @param {unknown} value */
const shellQuote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

/** @type {Record<string, string>} */
const GREP = {
  title: "<title[^<]*",
  description: "<meta[^>]*name=[\"']?description[^>]*>",
  canonical: "<link[^>]*rel=[\"']?canonical[^>]*>",
  "robots-meta": "<meta[^>]*name=[\"']?robots[^>]*>",
  hreflang: "<link[^>]*hreflang[^>]*>",
  social: "<meta[^>]*property=[\"']?og:[^>]*>",
  schema: "<script[^>]*application/ld\\+json[^>]*>",
  h1: "<h1[^<]*",
  lang: "<html[^>]*>",
  "js-content": "<h1[^<]*|<p[^<]{20,}"
};

/** @param {string} topic @param {string | undefined} pageUrl */
export function verifyCommand(topic, pageUrl) {
  if (!pageUrl) return "";
  let url;
  try {
    url = new URL(pageUrl);
  } catch {
    return "";
  }
  if (topic === "robots-txt" || topic === "llms" || topic === "sitemap") {
    const files = { "robots-txt": "robots.txt", llms: "llms.txt", sitemap: "sitemap.xml" };
    const file = files[topic];
    return `curl -sS -o /dev/null -w '%{http_code} %{content_type}\\n' ${shellQuote(`${url.origin}/${file}`)}`;
  }
  const pattern = GREP[topic];
  if (!pattern) return "";
  return `curl -sL ${shellQuote(url.href)} | grep -ioE ${shellQuote(pattern)}`;
}
