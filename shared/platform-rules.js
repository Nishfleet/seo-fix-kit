/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {{ host: string, status?: number | null, finalUrl?: string, canonical?: string, title?: string, robotsNoindex?: boolean }} PlatformHostProbe */
/** @typedef {{ agent: string, status?: number | null } & ReturnType<typeof headMetadata>} AiHeadProbe */

const LIST = 4;
const MAX_PLATFORM_PROBES = 3;

/** @type {[RegExp, string, string][]} */
const PLATFORM_HOSTS = [
  [/\.pages\.dev$/i, "Cloudflare Pages", "https://developers.cloudflare.com/pages/how-to/redirect-to-custom-domain/"],
  [
    /\.netlify\.app$/i,
    "Netlify",
    "https://docs.netlify.com/domains-https/custom-domains/#redirect-the-default-subdomain"
  ],
  [/\.vercel\.app$/i, "Vercel", "https://vercel.com/docs/deployments/generated-urls"],
  [/\.webflow\.io$/i, "Webflow", "https://help.webflow.com/hc/en-us/articles/33961307353619"],
  [/\.framer\.(?:app|website)$/i, "Framer", "https://www.framer.com/help/articles/how-to-connect-a-custom-domain/"],
  [
    /\.github\.io$/i,
    "GitHub Pages",
    "https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site"
  ],
  [/\.myshopify\.com$/i, "Shopify", "https://help.shopify.com/en/manual/domains/managing-domains/set-primary-domain"]
];

const DYNAMIC_LINK_HOSTS = /(?:^|\.)page\.link$|^app\.goo\.gl$/i;

/** @type {[RegExp, string][]} */
const NEWSLETTER_HOSTS = [
  [/\.substack\.com$/i, "Substack"],
  [/\.beehiiv\.com$/i, "beehiiv"],
  [/\.ghost\.io$/i, "Ghost(Pro)"],
  [/^(?:www\.)?buttondown\.(?:email|com)$/i, "Buttondown"],
  [/(?:^|\.)campaign-archive\.com$/i, "Mailchimp"],
  [/(?:^|\.)convertkit-mail\d*\.com$|\.kit\.com$/i, "Kit"],
  [/(?:^|\.)mailerlite\.com$/i, "MailerLite"]
];

/** @param {string | undefined} value */
const hostOf = (value) => {
  try {
    return new URL(String(value)).hostname.toLowerCase();
  } catch {
    return "";
  }
};

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

/** @param {string | undefined} title */
const titleParts = (title) =>
  String(title || "")
    .toLowerCase()
    .split(/\s[|–—·:-]\s|\s*[|–—·]\s*/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part.length >= 3);

/** @param {string | undefined} probeTitle @param {string} homeTitle */
const sameSiteTitle = (probeTitle, homeTitle) => {
  const own = new Set(titleParts(homeTitle));
  if (!own.size) return true;
  return titleParts(probeTitle).some((part) => own.has(part));
};

const ARCHIVE_PATH = /^\/(?:archive|subscribe|about|home|s\/[^/]+)?\/?$/i;

/** @param {AuditPage} page */
const linksOf = (page) => [...(page.rendered?.links || []), ...(page.static?.links || [])];

/** @param {string} [html] @param {string} [ownHost] */
export function platformHostsIn(html = "", ownHost = "") {
  const own = String(ownHost).toLowerCase();
  /** @type {Set<string>} */
  const found = new Set();
  for (const match of String(html).matchAll(
    /\b([a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9-]{1,63})*\.(?:pages\.dev|netlify\.app|vercel\.app|webflow\.io|framer\.app|framer\.website|github\.io|myshopify\.com))\b/gi
  )) {
    const host = match[1].toLowerCase();
    if (host !== own && !/^(?:www|cdn|assets|static)\./.test(host)) found.add(host);
  }
  return [...found];
}

/** @param {string} [homeHtml] @param {string} [ownHost] */
export function platformProbeTargets(homeHtml = "", ownHost = "") {
  return platformHostsIn(homeHtml, ownHost)
    .filter((host) => !/^checkout\.|^shop\.app$/.test(host))
    .slice(0, MAX_PLATFORM_PROBES);
}

/** @param {string} [html] */
export function headMetadata(html = "") {
  const source = String(html);
  const headEnd = source.search(/<\/head>|<body[\s>]/i);
  const head = headEnd >= 0 ? source.slice(0, headEnd) : "";
  const body = headEnd >= 0 ? source.slice(headEnd) : source;
  /** @param {string} text @param {RegExp} pattern */
  const has = (text, pattern) => pattern.test(text);
  const TITLE = /<title[^>]*>\s*[^<\s]/i;
  const DESCRIPTION = /<meta\b(?=[^>]*name=["']?description\b)[^>]*>/i;
  const CANONICAL = /<link\b(?=[^>]*rel=["']?canonical\b)[^>]*>/i;
  return {
    head: { title: has(head, TITLE), description: has(head, DESCRIPTION), canonical: has(head, CANONICAL) },
    body: { title: has(body, TITLE), description: has(body, DESCRIPTION), canonical: has(body, CANONICAL) },
    nextjs: /\/_next\/static\/|__NEXT_DATA__|self\.__next_f/i.test(source)
  };
}

/** @param {{ pages?: AuditPage[], probes?: { platformHosts?: PlatformHostProbe[], aiHeads?: AiHeadProbe[] }, home?: AuditPage | null }} [context] */
export function platformFindings({ pages = [], probes = {}, home: siteHome = null } = {}) {
  const findings = [];
  const home = siteHome || pages[0] || {};
  const own = hostOf(home.finalUrl || home.url).replace(/^www\./, "");

  const duplicates = (probes.platformHosts || []).filter((probe) => {
    if (probe.status !== 200) return false;
    const landed = hostOf(probe.finalUrl).replace(/^www\./, "");
    if (landed === own) return false;
    if (probe.canonical && hostOf(probe.canonical).replace(/^www\./, "") === own) return false;
    if (!sameSiteTitle(probe.title, home.rendered?.title || home.static?.title || "")) return false;
    return probe.robotsNoindex !== true;
  });
  if (duplicates.length) {
    const named = duplicates.map((probe) => {
      const platform = PLATFORM_HOSTS.find(([pattern]) => pattern.test(probe.host));
      return { ...probe, platform: platform?.[1] || "the platform", doc: platform?.[2] || "" };
    });
    findings.push(
      finding(
        "warning",
        "The platform's default address still serves a copy of the site",
        "Hosts give every site a default address such as *.pages.dev, *.netlify.app, *.vercel.app, *.webflow.io or *.myshopify.com. When it still answers with the full site, and no redirect or canonical points to your domain, Google can index the copy and split links and rankings between the two.",
        `${listed(named.map((probe) => `${probe.host} (${probe.platform}) answers 200${probe.title ? ` with “${probe.title}”` : ""}`))}.`,
        "Redirect the default address to your domain with a 301 (most hosts have a setting for it), or at least serve a canonical to your domain and noindex on it. For Shopify Hydrogen, password-protect or redirect the Online Store theme.",
        { source: named[0].doc || undefined }
      )
    );
  }

  const streamed = (probes.aiHeads || []).filter(
    (probe) =>
      probe.status === 200 && !probe.head.title && (probe.body.title || probe.body.description || probe.body.canonical)
  );
  if (streamed.length)
    findings.push(
      finding(
        "warning",
        "AI crawlers get the title and meta tags outside the head",
        streamed.some((probe) => probe.nextjs)
          ? "Since Next.js 15.2, metadata is streamed into the body for any user agent not on its htmlLimitedBots list. Browsers fix it up, but AI crawlers that read raw HTML see a page with no title, description or canonical in the head."
          : "When we fetched the homepage as AI crawlers, the title, description or canonical came after the head. Crawlers that read raw HTML may ignore them.",
        `${listed(streamed.map((probe) => `${probe.agent}: no title in the head, ${[probe.body.title && "title", probe.body.description && "description", probe.body.canonical && "canonical"].filter(Boolean).join(", ")} in the body`))}.`,
        "In Next.js, add the AI crawlers to htmlLimitedBots in next.config (for example /GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|PerplexityBot|Google-Extended/), or render metadata without streaming. Then fetch the page with an AI user agent and check the head.",
        { source: "https://nextjs.org/docs/app/api-reference/config/next-config-js/htmlLimitedBots" }
      )
    );

  /** @type {string[]} */
  const dynamic = [];
  /** @type {Map<string, { service: string, page: string }>} */
  const newsletters = new Map();
  for (const page of pages)
    for (const link of linksOf(page)) {
      const host = hostOf(link.href);
      if (!host) continue;
      if (DYNAMIC_LINK_HOSTS.test(host) && dynamic.length < 20) dynamic.push(`${pathOf(page.url)} → ${link.href}`);
      const newsletter = NEWSLETTER_HOSTS.find(([pattern]) => pattern.test(host));
      let linkPath;
      try {
        linkPath = new URL(String(link.href)).pathname;
      } catch {
        linkPath = "";
      }
      if (newsletter && ARCHIVE_PATH.test(linkPath) && !newsletters.has(host))
        newsletters.set(host, { service: newsletter[1], page: pathOf(page.url) });
    }
  if (dynamic.length)
    findings.push(
      finding(
        "warning",
        "Links use Firebase Dynamic Links, which no longer work",
        "Google shut down Firebase Dynamic Links on 25 August 2025. Links on page.link and app.goo.gl addresses now fail, so “Get the app” and share buttons that use them are dead ends.",
        `${listed([...new Set(dynamic)])}.`,
        "Replace each link with a direct App Store or Google Play link, or with Universal Links and Android App Links on your own domain.",
        { source: "https://firebase.google.com/support/dynamic-links-faq" }
      )
    );
  if (newsletters.size)
    findings.push(
      finding(
        "notice",
        "The newsletter archive lives on another domain",
        "Newsletter platforms publish every issue as a web page. On the platform's subdomain, those pages build search value for the platform's address instead of yours, and they often duplicate your blog posts.",
        `${listed([...newsletters].map(([host, info]) => `${host} (${info.service}), linked from ${info.page}`))}.`,
        "Put the archive on your own domain: most platforms support a custom domain or subdomain (newsletter.yourdomain.com). If issues repeat blog posts, set a canonical to the blog post or keep the archive out of search.",
        {
          source: "https://www.beehiiv.com/support/article/37100791400727-seo-settings-for-your-website",
          effort: "30-90 min"
        }
      )
    );
  return findings;
}
