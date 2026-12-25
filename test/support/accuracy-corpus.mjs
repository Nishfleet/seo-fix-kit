const html = (headers = {}) => ({ "content-type": "text/html; charset=utf-8", ...headers });
const page = (body, headers, status = 200) => ({ status, headers: html(headers), body });
const text = (body, type = "text/plain; charset=utf-8") => ({ status: 200, headers: { "content-type": type }, body });
const redirect = (location, status = 301) => ({ status, headers: { location }, body: "" });

const PROSE =
  "Harbour Lane Bakery bakes sourdough, rye and seeded loaves every morning from flour milled twenty miles away. ";
const prose = (sentences = 20) => PROSE.repeat(sentences).trim();

const SECURE_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'self'",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cache-control": "public, max-age=300"
};

const ORG_SCHEMA = (origin) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Harbour Lane Bakery",
    url: `${origin}/`,
    logo: `${origin}/logo.png`
  })}</script>`;

const NAV =
  '<nav><a href="/">Home</a><a href="/pricing">Pricing</a><a href="/about">About</a><a href="/contact">Contact</a></nav>';

function doc(origin, path, o = {}) {
  const title =
    "title" in o ? o.title : `Harbour Lane Bakery ${path === "/" ? "home" : path.slice(1)} | Fresh bread daily`;
  const description =
    "description" in o
      ? o.description
      : `Harbour Lane Bakery ${path === "/" ? "home page" : path.slice(1)}: sourdough, rye and seeded loaves baked every morning.`;
  const canonical = o.canonical === undefined ? `${origin}${path}` : o.canonical;
  const h1 = o.h1 === undefined ? `Harbour Lane Bakery ${path === "/" ? "" : path.slice(1)}`.trim() : o.h1;
  return [
    "<!doctype html>",
    `<html lang="${o.lang || "en"}">`,
    "<head>",
    `<meta charset="${o.charset || "utf-8"}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    title === null ? "" : `<title>${title}</title>`,
    description === null ? "" : `<meta name="description" content="${description}">`,
    canonical ? `<link rel="canonical" href="${canonical}">` : "",
    '<link rel="icon" href="/favicon.ico">',
    o.robotsMeta ? `<meta name="robots" content="${o.robotsMeta}">` : "",
    o.head || "",
    o.noOrg ? "" : ORG_SCHEMA(origin),
    "</head>",
    "<body>",
    o.body ??
      [
        `<header>${o.nav ?? NAV}</header>`,
        "<main>",
        h1 ? `<h1>${h1}</h1>` : "",
        `<p>${prose(o.sentences ?? 22)}</p>`,
        "<h2>How we bake</h2>",
        `<p>${prose(4)}</p>`,
        o.main || "",
        "</main>",
        '<footer><a href="/about">About</a> <a href="/contact">Contact</a></footer>'
      ].join(""),
    "</body>",
    "</html>"
  ].join("");
}

const robotsAllowAll = (origin) => `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
const sitemapFor = (origin, paths) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths
    .map((path) => `<url><loc>${origin}${path}</loc></url>`)
    .join("")}</urlset>`;
const LLMS = "# Harbour Lane Bakery\n\n> Fresh bread baked daily.\n\n- [Pricing](/pricing): loaf prices\n";

function site(name, build) {
  return {
    name,
    serve(path, request) {
      const spec = build(request.origin, request);
      if (spec.serve) {
        const custom = spec.serve(path, request);
        if (custom !== undefined) return custom;
      }
      if (path === "/robots.txt")
        return spec.robots === null ? null : text(spec.robots ?? robotsAllowAll(request.origin));
      if (path === "/sitemap.xml")
        return spec.sitemap === null
          ? null
          : text(spec.sitemap ?? sitemapFor(request.origin, Object.keys(spec.pages || {})), "application/xml");
      if (path === "/llms.txt") return spec.llms === null ? null : text(spec.llms ?? LLMS);
      if (path === "/favicon.ico") return { status: 200, headers: { "content-type": "image/x-icon" }, body: "ico" };
      if (path === "/logo.png") return { status: 200, headers: { "content-type": "image/png" }, body: "png" };
      const entry = spec.pages?.[path];
      if (!entry) return spec.fallback ? spec.fallback(path, request) : undefined;
      const body = request.render && entry.rendered !== undefined ? entry.rendered : entry.raw;
      return { status: entry.status || 200, headers: html({ ...SECURE_HEADERS, ...entry.headers }), body };
    }
  };
}

const standardPages = (origin, overrides = {}) => ({
  "/": { raw: doc(origin, "/", overrides["/"]) },
  "/pricing": { raw: doc(origin, "/pricing", overrides["/pricing"]) },
  "/about": { raw: doc(origin, "/about", overrides["/about"]) },
  "/contact": { raw: doc(origin, "/contact", overrides["/contact"]) }
});

const SPA_SHELL = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Harbour Lane Bakery | Fresh bread daily</title><meta name="description" content="Sourdough, rye and seeded loaves baked every morning in Harbour Lane."><link rel="icon" href="/favicon.ico"><script type="module" crossorigin src="/assets/index-4f2a9c.js"></script></head><body><div id="root"></div></body></html>`;

const WALL = (title, body, extraHead = "") =>
  `<!DOCTYPE html><html><head><title>${title}</title>${extraHead}<meta name="robots" content="noindex, nofollow"></head><body>${body}</body></html>`;

function minifiedDoc(origin, path, { main = "", htmlAttrs = "" } = {}) {
  const label = path === "/" ? "home" : path.slice(1);
  return [
    `<!doctype html><html lang=en${htmlAttrs}><head><meta charset=utf-8>`,
    '<meta name=viewport content="width=device-width,initial-scale=1">',
    `<title>Harbour Lane Bakery ${label} | Fresh bread daily</title>`,
    `<meta name=description content="Harbour Lane Bakery ${label}: sourdough, rye and seeded loaves baked every morning.">`,
    `<link rel=canonical href=${origin}${path}><link rel=icon href=/favicon.ico>`,
    "<script async src=/js/analytics.js></script><script defer src=/js/app.js></script>",
    `<script type=application/ld+json>${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Harbour Lane Bakery",
      url: `${origin}/`,
      logo: `${origin}/logo.png`
    })}</script>`,
    "</head><body><header><nav><a href=/>Home</a><a href=/pricing>Pricing</a><a href=/about>About</a><a href=/contact>Contact</a></nav></header>",
    `<main><h1>Harbour Lane Bakery ${label}</h1><p>${prose(22)}</p><h2>How we bake</h2><p>${prose(4)}</p>${main}</main>`,
    "<footer><a href=/about>About</a> <a href=/contact>Contact</a></footer></body></html>"
  ].join("");
}

const minifiedPages = (origin, home = {}) =>
  Object.fromEntries(
    ["/", "/pricing", "/about", "/contact"].map((path) => [
      path,
      { raw: minifiedDoc(origin, path, path === "/" ? home : {}) }
    ])
  );

const AGENCY_ABOUT_HEADS = { count: 0 };

export const SITES = [
  site("clean", (origin) => ({ pages: standardPages(origin) })),

  site("spa-404-fallback", (origin) => ({
    pages: { "/": { raw: SPA_SHELL, rendered: doc(origin, "/", { canonical: null }) } },
    fallback: (path) => (path.startsWith("/pricing") ? page(doc(origin, "/pricing"), {}, 404) : undefined)
  })),

  site("hugo-minified", (origin) => ({
    pages: minifiedPages(origin, {
      main: '<img src=/logo.png alt width=400 height=300><img src=/logo.png alt="" width=800 height=4>'
    })
  })),

  site("astro-minified", (origin) => ({
    pages: minifiedPages(origin, {
      htmlAttrs: " data-astro-cid-x7a1 data-theme=light",
      main: '<img src=/logo.png alt="" width=800 height=4 data-astro-cid-x7a1><img src=/logo.png width=1200 height=600 loading=lazy>'
    })
  })),

  site("spa-vite", (origin) => ({
    pages: {
      "/": { raw: SPA_SHELL, rendered: doc(origin, "/", { canonical: null }) },
      "/pricing": { raw: SPA_SHELL, rendered: doc(origin, "/pricing", { canonical: null }) }
    },
    fallback: () => page(SPA_SHELL)
  })),

  site("nextjs-ssr", (origin) => ({
    pages: {
      "/": {
        raw: doc(origin, "/", {
          head: '<meta name="next-head-count" content="4"><link rel="preload" href="/_next/static/css/app.css" as="style">',
          main: `<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}},"page":"/","buildId":"b1"}</script>`
        })
      },
      "/pricing": { raw: doc(origin, "/pricing") },
      "/about": { raw: doc(origin, "/about") },
      "/contact": { raw: doc(origin, "/contact") }
    }
  })),

  site("shopify-like", (origin) => ({
    pages: {
      "/": {
        raw: doc(origin, "/", {
          head: '<link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0001/t/1/assets/theme.css"><script>window.Shopify = {"shop":"harbour-lane.myshopify.com"};</script>'
        })
      },
      "/products/sourdough": {
        raw: doc(origin, "/products/sourdough", {
          title: "Country sourdough loaf | Harbour Lane Bakery",
          description: null,
          head: '<script>window.Shopify = {"shop":"harbour-lane.myshopify.com"};</script>'
        })
      },
      "/pricing": { raw: doc(origin, "/pricing") },
      "/about": { raw: doc(origin, "/about") },
      "/contact": { raw: doc(origin, "/contact") }
    }
  })),

  site("wordpress-like", (origin) => ({
    pages: {
      "/": {
        raw: doc(origin, "/", {
          description: null,
          head: '<meta name="generator" content="WordPress 6.7"><link rel="stylesheet" href="/wp-content/themes/bakery/style.css">'
        })
      },
      "/pricing": { raw: doc(origin, "/pricing") },
      "/about": { raw: doc(origin, "/about") },
      "/contact": { raw: doc(origin, "/contact") }
    }
  })),

  site("webflow-like", (origin) => ({
    pages: {
      "/": {
        raw: doc(origin, "/", {
          title: null,
          head: '<meta content="Webflow" name="generator">',
          main: '<img src="/logo.png" width="400" height="300">'
        }).replace("<html", '<html data-wf-site="65a1" data-wf-page="65a2"')
      },
      "/pricing": { raw: doc(origin, "/pricing") },
      "/about": { raw: doc(origin, "/about") },
      "/contact": { raw: doc(origin, "/contact") }
    }
  })),

  site("redirect-chain", (origin) => ({
    serve: (path) => {
      if (path === "/old") return redirect("/older");
      if (path === "/older") return redirect("/oldest", 302);
      if (path === "/oldest") return redirect("/");
      return undefined;
    },
    pages: standardPages(origin)
  })),

  site("redirect-loop", () => ({
    serve: (path) => {
      if (path === "/" || path === "/loop-a") return redirect("/loop-b", 302);
      if (path === "/loop-b") return redirect("/loop-a", 302);
      return undefined;
    }
  })),

  site("moved-to-new-origin", (origin, request) => ({
    serve: (path) => {
      if (path === "/robots.txt" || path === "/sitemap.xml" || path === "/llms.txt") return undefined;
      return redirect(`${request.origins["new-origin"]}${path}`);
    },
    robots: "User-agent: *\nDisallow: /\n"
  })),

  site("new-origin", (origin) => ({
    pages: standardPages(origin),
    robots: `User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: ${origin}/sitemap.xml\n`
  })),

  site("soft-404", (origin) => ({
    pages: standardPages(origin),
    fallback: () => page(doc(origin, "/"), SECURE_HEADERS)
  })),

  site("noindex", (origin) => ({
    pages: standardPages(origin, { "/": { robotsMeta: "noindex, nofollow" } })
  })),

  site("canonical-elsewhere", (origin) => ({
    pages: standardPages(origin, { "/": { canonical: "https://harbour-lane-bakery.example/" } })
  })),

  site("ai-bots-blocked", (origin) => ({
    pages: standardPages(origin),
    robots: [
      "# As a condition of accessing this website, you agree to abide by the following content signals:",
      "User-agent: *",
      "Content-Signal: search=yes, ai-train=no",
      "Allow: /",
      "",
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: ClaudeBot",
      "Disallow: /",
      "",
      "User-agent: PerplexityBot",
      "Disallow: /",
      "",
      "User-agent: OAI-SearchBot",
      "Disallow: /",
      "",
      `Sitemap: ${origin}/sitemap.xml`,
      ""
    ].join("\n")
  })),

  site("waf-cloudflare", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "Just a moment...",
              '<div id="cf-chl-widget"></div><p>Checking your browser before accessing the site.</p>'
            ),
            { "cf-mitigated": "challenge", server: "cloudflare" },
            403
          )
  })),

  site("waf-datadome", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "harbour-lane.example",
              '<p>Please enable JS and disable any ad blocker</p><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe>'
            ),
            { "x-datadome": "protected", server: "nginx" },
            403
          )
  })),

  site("waf-akamai", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "Access Denied",
              '<h1>Access Denied</h1>You don\'t have permission to access "http://harbour-lane.example/" on this server.<p>Reference #18.6a2e3e17.1733900000.1f0e2a3b</p>'
            ),
            { server: "AkamaiGHost" },
            403
          )
  })),

  site("waf-perimeterx", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "Access to this page has been denied",
              '<div id="px-captcha"></div><p>Press &amp; Hold to confirm you are a human (and not a bot).</p><script src="https://client.perimeterx.net/PXabc123/main.min.js"></script>'
            ),
            { server: "nginx" },
            403
          )
  })),

  site("waf-imperva", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "Request unsuccessful",
              '<p>Request unsuccessful. Incapsula incident ID: 1234000560012345678-123456789012345678</p><iframe src="/_Incapsula_Resource?CWUDNSAI=9"></iframe>'
            ),
            { "x-iinfo": "1-2-3", "x-cdn": "Imperva" },
            403
          )
  })),

  site("waf-sucuri", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "Sucuri WebSite Firewall - Access Denied",
              "<h1>Access Denied - Sucuri Website Firewall</h1><p>Block reason: Access from your area has been temporarily denied.</p>"
            ),
            { "x-sucuri-block": "BOT01", "x-sucuri-id": "11005", server: "Sucuri/Cloudproxy" },
            403
          )
  })),

  site("waf-vercel", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL("Vercel Security Checkpoint", "<p>We're verifying your browser</p><p>Vercel Security Checkpoint</p>"),
            { "x-vercel-mitigated": "challenge", server: "Vercel" },
            429
          )
  })),

  site("waf-aws", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            WALL(
              "Human Verification",
              '<script src="https://abc.token.awswaf.com/abc/challenge.js"></script><div id="challenge-container"></div>'
            ),
            { "x-amzn-waf-action": "challenge", server: "awselb/2.0" },
            202
          )
  })),

  site("cloudflare-1014", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            `<!DOCTYPE html><html lang="en-US"><head><title>CNAME Cross-User Banned | harbour-lane.example | Cloudflare</title><meta name="robots" content="noindex, nofollow"></head><body><div id="cf-error-details"><h1><span class="cf-error-type">Error</span><span class="cf-error-code">1014</span><small class="heading-ray-id">Ray ID: 8f1 &bull; 2026-12-12 10:00:00 UTC</small></h1><h2 class="cf-subheadline">CNAME Cross-User Banned</h2><h2>What happened?</h2><p>You've requested a page on a website that is part of the Cloudflare network. The host is configured as a CNAME across accounts on Cloudflare, which is prohibited by security policy.</p><p>Cloudflare Ray ID: <strong>8f1</strong> &bull; Performance &amp; security by Cloudflare</p></div></body></html>`,
            { server: "cloudflare" },
            403
          )
  })),

  site("cloudflare-521", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            `<!DOCTYPE html><html lang="en-US"><head><title>harbour-lane.example | 521: Web server is down</title><meta name="robots" content="noindex, nofollow"></head><body><div id="cf-wrapper"><header><h1><span class="inline-block">Web server is down</span> <span class="code-label">Error code 521</span></h1><div>Visit <a href="https://www.cloudflare.com/5xx-error-landing">cloudflare.com</a> for more information.</div></header><div id="what-happened-section"><h2>What happened?</h2><p>The web server is not returning a connection. As a result, the web page is not displaying.</p></div><div class="cf-error-footer"><p>Cloudflare Ray ID: <strong>8f2</strong> &bull; Performance &amp; security by Cloudflare</p></div></div></body></html>`,
            { server: "cloudflare" },
            521
          )
  })),

  site("parked", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            "<!doctype html><html><head><title>harbour-lane.example</title></head><body><h1>harbour-lane.example</h1><p>This domain is for sale! Make an offer today.</p><p>Related searches: bread, bakery near me</p></body></html>"
          )
  })),

  site("server-error", () => ({
    serve: (path) =>
      path === "/robots.txt"
        ? undefined
        : page(
            "<!doctype html><html><head><title>Internal Server Error</title></head><body><h1>Internal Server Error</h1></body></html>",
            {},
            500
          )
  })),

  site("huge-page", (origin) => ({
    pages: {
      ...standardPages(origin),
      "/": { raw: doc(origin, "/", { main: `<p>${prose(21_000)}</p>` }) },
      "/menu": { raw: doc(origin, "/menu", { main: `<p>${prose(14_000)}</p>` }) }
    }
  })),

  site("latin1", (origin) => ({
    serve: (path) =>
      path === "/"
        ? {
            status: 200,
            headers: { "content-type": "text/html; charset=windows-1252" },
            body: Buffer.from(
              doc(origin, "/", {
                charset: "windows-1252",
                title: "Café Crème | Harbour Lane Bakery",
                h1: "Café Crème and crème brûlée"
              }),
              "latin1"
            )
          }
        : undefined,
    pages: standardPages(origin)
  })),

  site("hreflang-broken", (origin) => ({
    pages: standardPages(origin, {
      "/": {
        head: `<link rel="alternate" hreflang="en-UK" href="${origin}/"><link rel="alternate" hreflang="de" href="/de/">`
      }
    })
  })),

  site("duplicate-titles", (origin) => ({
    pages: standardPages(origin, {
      "/": { title: "Harbour Lane Bakery" },
      "/pricing": { title: "Harbour Lane Bakery" },
      "/about": { title: "Harbour Lane Bakery" },
      "/contact": { title: "Harbour Lane Bakery" }
    })
  })),

  site("h1-after-render", (origin) => ({
    pages: {
      ...standardPages(origin),
      "/": {
        raw: doc(origin, "/", { h1: "" }).replace("<main>", '<main><div id="hero"></div>'),
        rendered: doc(origin, "/")
      }
    }
  })),

  site("no-robots-no-sitemap", (origin) => ({
    pages: standardPages(origin),
    robots: null,
    sitemap: null,
    llms: null
  })),

  site("astro-sitemap-index-only", (origin) => ({
    pages: standardPages(origin),
    robots: "User-agent: *\nAllow: /\n",
    sitemap: null,
    serve(path) {
      if (path === "/sitemap-index.xml")
        return text(
          `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${origin}/sitemap-0.xml</loc></sitemap></sitemapindex>`,
          "application/xml"
        );
      if (path === "/sitemap-0.xml")
        return text(sitemapFor(origin, ["/", "/pricing", "/about", "/contact"]), "application/xml");
      return undefined;
    }
  })),

  site("site-consistency", (origin) => ({
    pages: {
      "/": {
        raw: doc(origin, "/", {
          nav: '<nav><a href="/">Home</a><a href="/features">Features</a><a href="/about">About</a><a href="/contact">Contact</a></nav>',
          head: [
            '<link rel="describedby" href="/llms.txt" type="text/markdown">',
            '<meta property="og:site_name" content="Harbour Lane Bakery">',
            '<script async src="https://www.googletagmanager.com/gtag/js?id=G-TEST12345"></script>',
            `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: "Harbour Lane Bakery", url: `${origin}/` })}</script>`
          ].join("")
        }).replace('<link rel="icon" href="/favicon.ico">', '<link rel="icon" href="/icon.png">')
      },
      "/pricing": {
        raw: doc(origin, "/pricing", { noOrg: true }).replace('<link rel="icon" href="/favicon.ico">', "")
      },
      "/features": { raw: doc(origin, "/features") },
      "/about": { raw: doc(origin, "/about") },
      "/contact": { raw: doc(origin, "/contact") }
    },
    serve: (path) =>
      path === "/icon.png"
        ? { status: 200, headers: { "content-type": "image/png" }, body: "png" }
        : path === "/favicon.ico"
          ? null
          : undefined
  })),

  { name: "closed-port", closed: true, serve: () => undefined },

  site("agency-wordpress", (origin, request) => {
    const ld = (types) =>
      `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@graph": types.map((type) => ({ "@type": type, name: "Harbour Lane SEO" }))
      })}</script>`;
    const nav =
      '<nav><a href="/">Home</a><a href="/seo">SEO</a><a href="/ppc">PPC</a><a href="/about">About</a><a href="/contact">Contact</a><a href="/schedule">Book a call</a></nav>';
    return {
      pages: {
        "/": { raw: doc(origin, "/", { nav }) },
        "/seo": { raw: doc(origin, "/seo", { nav, head: ld(["Service", "Offer", "UnitPriceSpecification"]) }) },
        "/ppc": { raw: doc(origin, "/ppc", { nav, head: ld(["Product", "Service", "AggregateRating"]) }) },
        "/schedule": { raw: doc(origin, "/schedule", { nav }) },
        "/contact": {
          raw: doc(origin, "/contact", {
            nav,
            main: '<form><label>Email <input type="email" name="email"></label><label><input type="checkbox" name="features"> Online payments</label><label>Project <textarea name="message"></textarea></label><button>Send my project</button></form>'
          })
        }
      },
      serve: (path) => {
        if (path !== "/about") return undefined;
        AGENCY_ABOUT_HEADS.count += request.method === "HEAD" ? 1 : 0;
        if (request.method === "HEAD" && AGENCY_ABOUT_HEADS.count === 1) return page("<h1>Error</h1>", {}, 500);
        return page(doc(origin, "/about", { nav }));
      }
    };
  })
];

const MISSING_H1 = { describe: "missing H1", title: /missing (?:an )?h1|no h1|h1 (?:is )?missing/i };
const MISSING_TITLE = {
  describe: "missing title",
  title: /missing (?:or weak )?(?:a |the )?(?:page )?title|no title/i
};
const CALLED_HOME = { describe: 'a page that is not the homepage called "home"', title: / on home$/ };
const JS_ONLY_TEXT = {
  describe: "text only after JavaScript",
  title: /needs JavaScript|only after JavaScript|empty page/i
};
const MISSING_DESC = { describe: "missing meta description", title: /meta description/i };
const THIN = { describe: "thin content", title: /thin content|low word count|few words/i };

const MINIFIED_FALSE_ALARMS = [
  MISSING_H1,
  MISSING_TITLE,
  MISSING_DESC,
  THIN,
  { describe: "missing canonical", title: /missing canonical/i },
  { describe: "missing html lang", title: /html language missing/i },
  { describe: "missing charset", title: /character encoding missing/i },
  { describe: "missing viewport", title: /viewport meta tag missing/i },
  { describe: "no internal links", title: /no (?:rendered )?internal links/i },
  { describe: "pricing missing from menu", title: /pricing page is missing/i },
  { describe: "structured data missing", title: /structured data opportunity/i }
];

export const FIXTURES = [
  {
    name: "minified-hugo-unquoted-attributes",
    site: "hugo-minified",
    path: "/",
    mustNot: [
      ...MINIFIED_FALSE_ALARMS,
      { describe: 'bare alt and alt="" read as missing alt', title: /images missing alt/i }
    ]
  },
  {
    name: "minified-astro-one-image-without-alt",
    site: "astro-minified",
    path: "/",
    expect: [{ describe: "the one image with no alt", title: /images missing alt/i, evidence: /^1\/2 images/ }],
    mustNot: MINIFIED_FALSE_ALARMS
  },
  {
    name: "spa-route-served-with-404",
    site: "spa-404-fallback",
    path: "/pricing",
    expect: [
      {
        describe: "a real page that answers 404",
        title: /^Page shows content but answers with HTTP 404 on \/pricing$/,
        evidence: /HTTP 404 for .*\/pricing/
      }
    ],
    mustNot: [MISSING_H1, MISSING_TITLE, MISSING_DESC, THIN]
  },
  {
    name: "clean-home",
    site: "clean",
    path: "/",
    mustNot: [MISSING_H1, MISSING_TITLE, MISSING_DESC, THIN, { describe: "soft 404", title: /soft 404/i }]
  },
  {
    name: "clean-pricing",
    site: "clean",
    path: "/pricing",
    mustNot: [
      MISSING_H1,
      MISSING_TITLE,
      MISSING_DESC,
      THIN,
      CALLED_HOME,
      { describe: "pricing missing from menu", title: /pricing page is missing/i }
    ]
  },
  {
    name: "spa-empty-root",
    site: "spa-vite",
    path: "/",
    expect: [JS_ONLY_TEXT],
    mustNot: [MISSING_H1, THIN, { describe: "no internal links", title: /no internal links|orphan/i }]
  },
  {
    name: "spa-pricing",
    site: "spa-vite",
    path: "/pricing",
    expect: [JS_ONLY_TEXT],
    mustNot: [MISSING_H1, THIN, CALLED_HOME]
  },
  { name: "nextjs-ssr", site: "nextjs-ssr", path: "/", mustNot: [MISSING_H1, MISSING_TITLE, MISSING_DESC, THIN] },
  {
    name: "shopify-product-no-description",
    site: "shopify-like",
    path: "/products/sourdough",
    expect: [MISSING_DESC],
    mustNot: [MISSING_H1, MISSING_TITLE, CALLED_HOME]
  },
  {
    name: "wordpress-no-description",
    site: "wordpress-like",
    path: "/",
    expect: [MISSING_DESC],
    mustNot: [MISSING_H1, MISSING_TITLE]
  },
  {
    name: "webflow-no-title-no-alt",
    site: "webflow-like",
    path: "/",
    expect: [MISSING_TITLE, { describe: "image without alt text", title: /alt text|missing alt/i }],
    mustNot: [MISSING_H1]
  },
  {
    name: "redirect-chain",
    site: "redirect-chain",
    path: "/old",
    expect: [{ describe: "redirect chain", title: /long redirect chain/i, evidence: /\/old.*\/older.*\/oldest/ }],
    mustNot: [MISSING_H1, THIN]
  },
  { name: "redirect-loop", site: "redirect-loop", path: "/", outcome: { kind: "REDIRECT_LOOP" } },
  {
    name: "moved-to-new-origin",
    site: "moved-to-new-origin",
    path: "/pricing",
    mustNot: [
      {
        describe: "robots.txt of the old origin blocks everything",
        title: /robots\.txt blocks|blocked by robots|disallow/i
      },
      MISSING_H1,
      CALLED_HOME
    ],
    expect: [{ describe: "the address redirects", title: /redirects/i }],
    check: (report) => {
      const gpt = report.crawlerAccess?.ai?.find((bot) => bot.agent === "GPTBot");
      return gpt?.allowed === false ? "" : "GPTBot should be read as blocked by the new origin's robots.txt";
    }
  },
  {
    name: "soft-404",
    site: "soft-404",
    path: "/",
    expect: [{ describe: "soft 404 on made-up URLs", title: /soft 404|missing pages? (?:return|answer)|200 for/i }]
  },
  {
    name: "noindex",
    site: "noindex",
    path: "/",
    expect: [{ describe: "page is noindex", title: /noindex|not be indexed|can't be indexed|cannot be indexed/i }]
  },
  {
    name: "canonical-to-another-host",
    site: "canonical-elsewhere",
    path: "/",
    expect: [{ describe: "canonical points to another host", title: /canonical/i }]
  },
  {
    name: "ai-bots-blocked-content-signal",
    site: "ai-bots-blocked",
    path: "/",
    expect: [{ describe: "AI answer bots blocked", title: /AI|answer|PerplexityBot|OAI-SearchBot/i }],
    mustNot: [
      {
        describe: "Content-Signal read as a robots.txt error",
        title: /robots\.txt (?:has|contains) (?:invalid|unknown)|syntax/i
      }
    ],
    check: (report) => {
      const blocked = (report.crawlerAccess?.ai || []).filter((bot) => !bot.allowed).map((bot) => bot.agent);
      return ["GPTBot", "ClaudeBot", "PerplexityBot", "OAI-SearchBot"].every((agent) => blocked.includes(agent))
        ? ""
        : `AI bots read as blocked: ${blocked.join(", ") || "none"}`;
    }
  },
  { name: "waf-cloudflare", site: "waf-cloudflare", outcome: { kind: "challenge", vendor: "Cloudflare" } },
  { name: "waf-datadome", site: "waf-datadome", outcome: { kind: "challenge", vendor: "DataDome" } },
  { name: "waf-akamai", site: "waf-akamai", outcome: { kind: "challenge", vendor: "Akamai" } },
  { name: "waf-perimeterx", site: "waf-perimeterx", outcome: { kind: "challenge", vendor: "HUMAN" } },
  { name: "waf-imperva", site: "waf-imperva", outcome: { kind: "challenge", vendor: "Imperva" } },
  { name: "waf-sucuri", site: "waf-sucuri", outcome: { kind: "challenge", vendor: "Sucuri" } },
  { name: "waf-vercel", site: "waf-vercel", outcome: { kind: "challenge", vendor: "Vercel" } },
  { name: "waf-aws", site: "waf-aws", outcome: { kind: "challenge", vendor: "AWS WAF" } },
  { name: "cloudflare-1014", site: "cloudflare-1014", outcome: { kind: "cdn-error", vendor: "Cloudflare" } },
  { name: "cloudflare-521", site: "cloudflare-521", outcome: { kind: "cdn-error", vendor: "Cloudflare" } },
  { name: "parked-domain", site: "parked", outcome: { kind: "parked" } },
  { name: "server-error-500", site: "server-error", outcome: { kind: "http-error" } },
  { name: "not-found-404", site: "clean", path: "/this-page-is-not-here", outcome: { kind: "http-error" } },
  { name: "connection-refused", site: "closed-port", outcome: { kind: "CONNECTION_REFUSED" } },
  {
    name: "huge-page",
    site: "huge-page",
    path: "/",
    expect: [{ describe: "HTML over Google's 2 MB limit", title: /2 MB/i }]
  },
  {
    name: "large-page-size-reported-in-full",
    site: "huge-page",
    path: "/menu",
    expect: [{ describe: "large HTML, sized past the 1 MB read limit", title: /large html/i, evidence: /1\.[3-5] MB/ }]
  },
  {
    name: "windows-1252-charset",
    site: "latin1",
    path: "/",
    mustNot: [MISSING_H1, MISSING_TITLE, { describe: "garbled text", title: /encoding|charset|mojibake/i }],
    check: (report) => {
      const page = report.pages?.[0] || {};
      const titles = [page.static?.title, page.rendered?.title].map(String);
      return titles.every((title) => title.startsWith("Café Crème")) ? "" : `titles decoded as ${titles.join(" / ")}`;
    }
  },
  {
    name: "hreflang-errors",
    site: "hreflang-broken",
    path: "/",
    expect: [
      { describe: "invalid hreflang code en-UK", title: /invalid hreflang code/i },
      { describe: "relative hreflang URL", title: /hreflang uses relative urls/i },
      { describe: "no x-default", title: /x-default/i }
    ]
  },
  {
    name: "duplicate-titles-across-pages",
    site: "duplicate-titles",
    path: "/",
    maxPages: 4,

    expect: [{ describe: "the same title on several pages", title: /duplicate title/i, where: "plan" }]
  },
  {
    name: "h1-only-after-render",
    site: "h1-after-render",
    path: "/",
    mustNot: [MISSING_H1]
  },
  {
    name: "site-facts-from-the-homepage-when-checking-home",
    site: "site-consistency",
    path: "/",
    expect: [
      { describe: "pricing page missing from the homepage menu", title: /pricing page is missing from the main menu/i }
    ],
    mustNot: [
      { describe: "no analytics (the homepage has Google Analytics)", title: /^no analytics tag found/i },
      { describe: "llms.txt not linked (the homepage links it)", title: /llms\.txt isn't linked/i },
      { describe: "no favicon (the homepage declares one)", title: /^no favicon/i }
    ]
  },
  {
    name: "site-facts-from-the-homepage-when-checking-pricing",
    site: "site-consistency",
    path: "/pricing",
    expect: [
      { describe: "pricing page missing from the homepage menu", title: /pricing page is missing from the main menu/i },
      {
        describe: "this page lacks the analytics tag the homepage has",
        title: /analytics tag is missing on some pages/i
      }
    ],
    mustNot: [
      { describe: "no analytics (the homepage has Google Analytics)", title: /^no analytics tag found/i },
      { describe: "llms.txt not linked (the homepage links it)", title: /llms\.txt isn't linked/i },
      { describe: "no favicon (the homepage declares one)", title: /^no favicon/i },
      CALLED_HOME
    ]
  },
  {
    name: "no-robots-no-sitemap",
    site: "no-robots-no-sitemap",
    path: "/",
    expect: [{ describe: "no XML sitemap", title: /sitemap/i }],
    mustNot: [{ describe: "robots.txt blocks crawlers", title: /blocks? (?:all|search|google)/i }]
  },
  {
    name: "astro-sitemap-only-at-sitemap-index",
    site: "astro-sitemap-index-only",
    path: "/",
    expect: [
      {
        describe: "robots.txt should name the sitemap that exists",
        title: /^Robots\.txt does not list your sitemap$/,
        snippet: /^Sitemap: https?:\/\/[^/]+\/sitemap-index\.xml$/
      }
    ],
    mustNot: [{ describe: "sitemap reported missing", title: /^Sitemap not found/ }]
  },
  {
    name: "agency-service-pages-call-booking-and-one-off-server-error",
    site: "agency-wordpress",
    path: "/",
    maxPages: 6,
    mustNot: [
      { describe: "a service page's Offer or review-star Product read as a shop", title: /can't finish a purchase/ },
      { describe: "a sales call held to a paid appointment's terms", title: /can't finish a booking/ },
      { describe: "one 500 under load reported as a dead link", title: /^Broken (?:internal links|link repeated)/ },
      { describe: "a quote form that asks about payments read as a checkout", title: /can't finish a purchase/ }
    ]
  }
];
