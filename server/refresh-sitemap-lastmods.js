import { readFileSync, writeFileSync } from "node:fs";
import {
  ROOT_PUBLIC_LASTMODS,
  ROOT_PUBLIC_PATHS,
  ROOT_UNDATED_PATHS,
  publicSitemapPaths
} from "../shared/root-sitemap.js";
import {
  FINGERPRINTS_FILE,
  currentPublicPageFingerprints,
  currentThinPaths,
  recordedPublicPageFingerprints,
  renderPublicPages
} from "../shared/public-page-fingerprints.js";

const ROOT_SITEMAP = new URL("../shared/root-sitemap.js", import.meta.url);
const THIN_PAGES = new URL("../shared/thin-pages.js", import.meta.url);
const SITEMAP = new URL("../public/sitemap.xml", import.meta.url);
const ORIGIN = "https://seofixkit.com";

const rendered = await renderPublicPages();
const current = await currentPublicPageFingerprints(rendered);
const thin = await currentThinPaths(rendered);
const recorded = recordedPublicPageFingerprints();
const lastmods = { ...ROOT_PUBLIC_LASTMODS };
const changed = ROOT_PUBLIC_PATHS.filter((path) => current[path] !== recorded[path]);

for (const path of changed) {
  const previous = Date.parse(lastmods[path] || "") || 0;
  lastmods[path] = new Date(Math.max(Date.now(), previous + 1000)).toISOString().replace(/\.\d{3}Z$/, "Z");
}

const lastmodsBlock = `export const ROOT_PUBLIC_LASTMODS = {\n${ROOT_PUBLIC_PATHS.map(
  (path) => `  "${path}": "${lastmods[path]}"`
).join(",\n")}\n};`;
const engine = readFileSync(ROOT_SITEMAP, "utf8");
writeFileSync(ROOT_SITEMAP, engine.replace(/export const ROOT_PUBLIC_LASTMODS = \{[\s\S]*?\n\};/, lastmodsBlock));

const thinBlock = `export const THIN_PATHS = [\n${thin.map((path) => `  "${path}"`).join(",\n")}\n];`;
const thinModule = readFileSync(THIN_PAGES, "utf8");
writeFileSync(THIN_PAGES, thinModule.replace(/export const THIN_PATHS = \[[\s\S]*?\];/, thinBlock));

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${publicSitemapPaths(
  { thin }
)
  .map((path) => `  <url><loc>${ORIGIN}${path}</loc><lastmod>${lastmods[path]}</lastmod></url>`)
  .join(
    "\n"
  )}\n${ROOT_UNDATED_PATHS.map((path) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join("\n")}\n</urlset>\n`;
writeFileSync(SITEMAP, sitemap);

writeFileSync(FINGERPRINTS_FILE, `${JSON.stringify(current, null, 2)}\n`);
console.log(changed.length ? `Refreshed lastmod for: ${changed.join(", ")}` : "All public page lastmods are current.");
console.log(`${thin.length} thin pages are noindex and out of the sitemap.`);
