/** @typedef {import("./audit/types").AuditPage} AuditPage */

const SIGNATURES = [
  {
    id: "next-pages",
    name: "Next.js (pages router)",
    family: "next",
    patterns: [/<script\b[^>]*\bid=["']__NEXT_DATA__["']/i]
  },
  {
    id: "next-app",
    name: "Next.js (app router)",
    family: "next",
    patterns: [/self\.__next_f\b/, /\/_next\/static\/chunks\/app\//]
  },
  { id: "next", name: "Next.js", family: "next", patterns: [/\/_next\/static\//, /<div\b[^>]*\bid=["']__next["']/i] },
  {
    id: "nuxt",
    name: "Nuxt",
    family: "nuxt",
    patterns: [/\bid=["']__NUXT_DATA__["']/, /window\.__NUXT__/, /<div\b[^>]*\bid=["']__nuxt["']/i, /\/_nuxt\//],
    generator: /^nuxt/i
  },
  {
    id: "sveltekit",
    name: "SvelteKit",
    family: "sveltekit",
    patterns: [/\/_app\/immutable\//, /\bdata-sveltekit-[a-z-]+=/, /__sveltekit_[a-z0-9]+/i],
    generator: /sveltekit/i
  },
  {
    id: "astro",
    name: "Astro",
    family: "astro",
    patterns: [/<astro-island\b/i, /\bdata-astro-cid-[a-z0-9]+/i, /\/_astro\/[^"']+\.(?:js|css)/],
    generator: /^astro\b/i
  },
  {
    id: "react-router",
    name: "React Router 7",
    family: "remix",
    patterns: [/window\.__reactRouterContext\b/, /__reactRouterManifest\b/]
  },
  { id: "remix", name: "Remix", family: "remix", patterns: [/window\.__remixContext\b/, /__remixManifest\b/] },
  {
    id: "gatsby",
    name: "Gatsby",
    family: "gatsby",
    patterns: [/<div\b[^>]*\bid=["']___gatsby["']/i],
    generator: /^gatsby/i
  },
  { id: "angular", name: "Angular", family: "angular", patterns: [/\bng-version=["'][\d.]+["']/] },
  {
    id: "wordpress",
    name: "WordPress",
    family: "wordpress",
    patterns: [/\/wp-content\/(?:themes|plugins|uploads)\//i, /\/wp-includes\//i, /\/wp-json\//i],
    generator: /^wordpress/i
  },
  {
    id: "shopify",
    name: "Shopify",
    family: "shopify",
    patterns: [/cdn\.shopify\.com\//i, /\bShopify\.theme\b/, /\/cdn\/shop\/(?:files|products|t)\//i]
  },
  {
    id: "webflow",
    name: "Webflow",
    family: "webflow",
    patterns: [/<html\b[^>]*\bdata-wf-(?:page|site)=/i, /assets\.website-files\.com|cdn\.prod\.website-files\.com/i],
    generator: /^webflow/i
  },
  {
    id: "wix",
    name: "Wix",
    family: "wix",
    patterns: [/static\.wixstatic\.com|static\.parastorage\.com/i],
    generator: /^wix\.com/i
  },
  {
    id: "squarespace",
    name: "Squarespace",
    family: "squarespace",
    patterns: [/static1\.squarespace\.com|assets\.squarespace\.com/i]
  },
  { id: "framer", name: "Framer", family: "framer", patterns: [/framerusercontent\.com/i], generator: /^framer/i },
  { id: "hugo", name: "Hugo", family: "static-site", patterns: [], generator: /^hugo\b/i },
  { id: "jekyll", name: "Jekyll", family: "static-site", patterns: [], generator: /^jekyll\b/i },
  { id: "eleventy", name: "Eleventy", family: "static-site", patterns: [], generator: /^eleventy\b/i },
  { id: "docusaurus", name: "Docusaurus", family: "static-site", patterns: [], generator: /^docusaurus\b/i }
];

const EMPTY_ROOT = /<div\b[^>]*\bid=["'](root|app)["'][^>]*>\s*<\/div>/i;
const MODULE_SCRIPT =
  /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["'][^"']*(?:\/assets\/index-[\w-]+\.js|\/src\/main\.[jt]sx?)["']/i;
const BUILDERS = [
  { id: "lovable", name: "Lovable", pattern: /lovable\.(?:dev|app)|gptengineer|lovable-tagger/i },
  { id: "bolt", name: "Bolt", pattern: /bolt\.new|stackblitz/i },
  { id: "v0", name: "v0", pattern: /v0\.dev|v0\.app/i },
  { id: "replit", name: "Replit", pattern: /replit\.(?:app|dev|com)/i }
];

/** @param {string} html */
function generatorOf(html) {
  const tag = /<meta\b[^>]*\bname=["']generator["'][^>]*>/i.exec(html)?.[0] || "";
  return /\bcontent=["']([^"']*)["']/i.exec(tag)?.[1]?.trim() || "";
}

export function detectFramework(html = "", { generator = "" } = {}) {
  const text = String(html || "").slice(0, 600_000);
  const gen = String(generator || generatorOf(text));
  const builder = BUILDERS.find((entry) => entry.pattern.test(text));
  for (const signature of SIGNATURES) {
    const pattern = signature.patterns.find((item) => item.test(text));
    const byGenerator = signature.generator?.test(gen);
    if (!pattern && !byGenerator) continue;
    return {
      id: signature.id,
      name: signature.name,
      family: signature.family,
      evidence: byGenerator ? `generator: ${gen.slice(0, 60)}` : String(pattern?.exec(text)?.[0]).slice(0, 80),
      ...(builder ? { builder: builder.id } : {})
    };
  }
  if (EMPTY_ROOT.test(text) && MODULE_SCRIPT.test(text)) {
    return {
      id: "vite-spa",
      name: builder ? `Vite + React (built with ${builder.name})` : "Vite single-page app",
      family: "vite-spa",
      evidence: "empty #root and a Vite module script",
      ...(builder ? { builder: builder.id } : {})
    };
  }
  if (EMPTY_ROOT.test(text) && /<script\b[^>]*\bsrc=/i.test(text)) {
    return { id: "spa", name: "Single-page app", family: "vite-spa", evidence: "empty app root filled by JavaScript" };
  }
  return { id: "html", name: "Static HTML", family: "html", evidence: "" };
}

/** @param {{ pages?: (AuditPage | null | undefined)[] }} [report] */
export function reportFramework(report = {}) {
  const page = (report.pages || []).find((entry) => entry?.static?.framework || entry?.rendered?.framework);
  return page?.static?.framework || page?.rendered?.framework || null;
}
