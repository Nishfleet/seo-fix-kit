import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ROOT_PUBLIC_PATHS } from "./audit-engine.js";
import worker from "../worker/index.js";

export const FINGERPRINTS_FILE = new URL("./public-page-fingerprints.json", import.meta.url);
const ORIGIN = "https://seofixkit.com";
const SPA_LANDING_FILES = [
  "src/pages/LandingPage.jsx",
  "src/pages/landing.css",
  "src/components/SiteChrome.jsx",
  "src/components/Icon.jsx",
  "src/components/ProofField.jsx",
  "src/design/tokens.css",
  "src/design/site.css",
  "shared/site-nav.js",
  "index.html",
  "public/tour/report.webp",
  "public/tour/pages.webp"
];

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

async function workerPageHtml(path) {
  const env = { ASSETS: { fetch: async () => new Response("", { status: 404 }) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`), env, ctx);
  if (response.status !== 200) throw new Error(`${path} rendered HTTP ${response.status}`);
  return response.text();
}

export function pageContent(html) {
  const pick = (pattern) => html.match(pattern)?.[0] || "";
  return [
    pick(/<title>[\s\S]*?<\/title>/),
    pick(/<meta name="description"[^>]*>/),
    pick(/<main\b[\s\S]*<\/main>/) || html
  ]
    .join("\n")
    .replace(/\snonce="[^"]*"/g, "");
}

function landingFingerprint() {
  const hash = createHash("sha256");
  SPA_LANDING_FILES.forEach((file, index) => {
    if (index > 0) hash.update("\n");
    hash.update(readFileSync(new URL(`../${file}`, import.meta.url)));
  });
  return hash.digest("hex");
}

export async function currentPublicPageFingerprints() {
  const fingerprints = {};
  for (const path of ROOT_PUBLIC_PATHS) {
    fingerprints[path] = path === "/" ? landingFingerprint() : sha256(pageContent(await workerPageHtml(path)));
  }
  return fingerprints;
}

export function recordedPublicPageFingerprints() {
  return JSON.parse(readFileSync(FINGERPRINTS_FILE, "utf8"));
}
