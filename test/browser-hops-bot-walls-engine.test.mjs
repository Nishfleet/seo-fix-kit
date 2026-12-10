import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { headerMayNoindex, headerNoindex, pageChecks } from "../extension/checks.js";
import { createAuditEngine, extractStaticFacts, isChallenged, isSlowResource } from "../shared/audit-engine.js";
import { mayBeGeneralNoindex } from "../shared/robots-directives.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const htmlPage = (title, extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}${extra}</head><body><h1>${title}</h1>${body}<p>${words}</p></body></html>`;

let server;
let origin;
const pages = {
  "/": () =>
    htmlPage(
      "Acme Tools home",
      "",
      ["spa", "jump", "vchal", "dd", "en", "joined"].map((path) => `<a href="/${path}">${path}</a>`).join(" ")
    ),
  "/spa": () => htmlPage("Acme loading", "<script>history.replaceState(null, '', '/spa?sort=popular')</script>"),
  "/jump": () => htmlPage("Acme old", '<script>location.replace("/landed")</script>'),
  "/landed": () => htmlPage("Acme landed"),
  "/en": () =>
    htmlPage(
      "Acme English",
      ["en", "fr", "de", "es"]
        .map((lang) => `<link rel="alternate" hreflang="${lang}" href="${origin}/${lang}">`)
        .join("")
    ),
  "/fr/": () => htmlPage("Acme français"),
  "/es": () => htmlPage("Acme español", '<meta name="robots" content="noindex">'),
  "/joined": () => htmlPage("Acme joined headers")
};

before(async () => {
  server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://x");
    if (url.pathname === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("User-agent: *\nAllow: /\n");
      return;
    }
    if (url.pathname === "/fr") {
      response.writeHead(301, { location: "/fr/" });
      response.end();
      return;
    }
    if (url.pathname === "/vchal") {
      response.writeHead(403, { "content-type": "text/html", "x-vercel-mitigated": "challenge" });
      response.end("<title>Vercel Security Checkpoint</title>");
      return;
    }
    if (url.pathname === "/dd") {
      response.writeHead(403, { "content-type": "text/html", "x-datadome": "protected" });
      response.end("blocked");
      return;
    }
    const page = pages[url.pathname];
    if (!page) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    if (url.pathname === "/joined") response.setHeader("X-Robots-Tag", ["bingbot: noarchive", "noindex"]);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(page());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const documentRequest = () => ({
  resourceType: () => "document",
  isNavigationRequest: () => true,
  frame: () => ({ parentFrame: () => null }),
  redirectedFrom: () => null
});

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      const handlers = {};
      const emit = (event, value) => (handlers[event] || []).forEach((handler) => handler(value));
      let body = "";
      let finalUrl = "";
      const load = async (url) => {
        const request = documentRequest();
        emit("request", request);
        const response = await fetch(url);
        body = await response.text();
        finalUrl = response.url;
        emit("requestfinished", request);
        return response;
      };
      return {
        on(event, handler) {
          (handlers[event] ||= []).push(handler);
        },
        async goto(url) {
          let response = await load(url);
          const target = body.match(/location\.replace\("([^"]+)"\)/)?.[1];
          if (target) response = await load(new URL(target, finalUrl));
          const rewrite = body.match(/history\.replaceState\(null, '', '([^']+)'\)/)?.[1];
          if (rewrite) {
            finalUrl = new URL(rewrite, finalUrl).href;
            body = body.replace("<title>Acme loading</title>", "<title>Acme popular tools</title>");
          }
          return { status: () => response.status, headers: () => ({}) };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          return { source: "rendered-dom", ...extractStaticFacts(body, finalUrl) };
        },
        async close() {}
      };
    },
    close: async () => {}
  }),
  pagespeedDisabled: true,
  allowLocalAudits: true,
  clock: { now: () => Date.UTC(2026, 0, 1), sleep: async () => {} }
});

test("joined header values that may hide a general noindex are told apart", () => {
  assert.equal(mayBeGeneralNoindex("bingbot: noarchive, noindex"), true);
  assert.equal(mayBeGeneralNoindex("otherbot: noindex, nofollow"), false);
  assert.equal(mayBeGeneralNoindex("noindex"), false);
  assert.equal(headerMayNoindex("bingbot: noarchive, noindex"), true);
  assert.equal(headerNoindex("bingbot: noarchive, noindex"), false);
});

test("bot walls from Vercel, DataDome, Sucuri and Akamai count as challenges", () => {
  assert.ok(isChallenged({ status: 403, headers: { "x-vercel-mitigated": "challenge" } }));
  assert.ok(isChallenged({ status: 403, headers: { "X-DataDome": "protected" } }));
  assert.ok(isChallenged({ status: 403, headers: { server: "AkamaiGHost" } }));
  assert.ok(!isChallenged({ status: 404, headers: { "x-vercel-mitigated": "challenge" } }));
  assert.ok(!isChallenged({ status: 403, headers: { server: "nginx" } }));
  assert.ok(isSlowResource({ status: null, error: "The operation timed out" }));
  assert.ok(!isSlowResource({ status: null, error: "ECONNREFUSED" }));
});

test("the extension says which AI and search crawlers robots.txt blocks", () => {
  const base = {
    url: "https://a.example/guide",
    title: "A guide to hand tools for small workshops",
    titleCount: 1,
    description: null,
    descriptionCount: 0,
    canonical: "",
    h1: ["Guide"],
    h2Count: 2,
    robots: "",
    lang: "en",
    viewport: true,
    hreflang: [],
    ogTitle: "Guide",
    ogImage: "https://a.example/a.png",
    schemaTypes: [],
    schemaErrors: 0,
    words: 600,
    links: 10,
    internalLinks: 8,
    nofollowInternal: 0,
    images: 1,
    imagesWithoutAlt: 0
  };
  const labels = (robotsTxt) => pageChecks({ ...base, robotsTxt });
  const blocked = labels("User-agent: GPTBot\nDisallow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /guide\n").find(
    (check) => /AI or search engine/.test(check.label)
  );
  assert.equal(blocked?.status, "bad");
  assert.match(blocked.detail, /OAI-SearchBot/);
  assert.doesNotMatch(blocked.detail, /GPTBot/);
  assert.ok(
    labels("User-agent: *\nAllow: /\n").some((check) => check.label.startsWith("AI answer and search crawlers"))
  );
});

test("a real audit skips history rewrites, trusts bot walls and checks same-host hreflang targets", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 8, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titled = (title) =>
    findings.filter((item) => item.title === title || String(item.title).startsWith(`${title} on `));
  const hops = JSON.stringify(titled("Pages redirect in the browser instead of on the server"));
  assert.match(hops, /\/jump → [^"]*\/landed/);
  assert.doesNotMatch(hops, /spa/);
  assert.doesNotMatch(JSON.stringify(titled("Broken internal links")), /vchal|\/dd/);
  assert.equal(titled("A bot challenge stopped some of our link checks").length, 1);
  const hreflang = JSON.stringify(titled("Hreflang points to pages that cannot be indexed"));
  assert.match(hreflang, /\/fr \(Redirects to/);
  assert.match(hreflang, /\/de \(Returns HTTP 404\)/);
  assert.match(hreflang, /\/es \(Robots meta tag says noindex\)/);
  assert.equal(titled("Noindex header may apply to every crawler").length, 1);
});
