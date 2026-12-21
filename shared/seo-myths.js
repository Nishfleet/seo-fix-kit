const GOOGLE = "https://developers.google.com/search";

export const SEO_MYTHS_PATH = "/seo-myths";

/** @type {{ id: string, myth: string, why: string[], sources: { label: string, href: string }[], instead: string, checks: string[], guard: { pattern: RegExp, severities: string[] } }[]} */
export const SEO_MYTHS = [
  {
    id: "keyword-density",
    myth: "Your page needs a target keyword density, plus a list of LSI keywords.",
    why: [
      "There is no percentage to hit. Google's own starter guide lists keyword placement tricks among the things not to focus on, and repeating a phrase to pad a page is keyword stuffing, which its spam policies name outright.",
      "LSI keyword lists come from an old information retrieval method that Google has never said it uses. Modern search reads meaning, so a page that covers its topic well already uses the words people expect.",
      "So we don't count how often a phrase appears and we don't hand you a list of related words to sprinkle in."
    ],
    sources: [
      { label: "Google SEO Starter Guide", href: `${GOOGLE}/docs/fundamentals/seo-starter-guide` },
      { label: "Google spam policies: keyword stuffing", href: `${GOOGLE}/docs/essentials/spam-policies` }
    ],
    instead:
      "We check that the page answers what people search for, and that its title and main heading are about the same thing.",
    checks: [
      "AI Answer Readiness: pages don't answer the questions people search",
      "Title and H1 name different topics",
      "Pages don't use the keyword you're targeting"
    ],
    guard: { pattern: /keyword density|\bLSI\b|latent semantic/i, severities: [] }
  },
  {
    id: "text-to-html-ratio",
    myth: "A low text-to-HTML ratio hurts your rankings.",
    why: [
      "Google documents how much of an HTML file Googlebot will fetch. It documents no ratio between visible text and markup, and a page with a lot of code around good content isn't marked down for it.",
      "A ratio score mostly tells you which framework built the page. It doesn't tell you whether a search engine can read the words that matter."
    ],
    sources: [
      { label: "Googlebot: how much of a page Google fetches", href: `${GOOGLE}/docs/crawling-indexing/googlebot` }
    ],
    instead:
      "We check whether the HTML is heavy enough to matter, and whether the main text is in the page a crawler gets or only appears after JavaScript runs.",
    checks: [
      "Large HTML response",
      "Make core answer content crawlable",
      "AI Answer Readiness: page text needs JavaScript, so AI crawlers see an empty page"
    ],
    guard: { pattern: /text.to.html|code.to.text/i, severities: [] }
  },
  {
    id: "domain-name",
    myth: "You need an exact-match domain, or a .com, to rank.",
    why: [
      "Google's starter guide says keywords in a domain name have hardly any effect beyond appearing in breadcrumbs. A brand name works just as well, and is easier to remember.",
      "Generic endings like .com, .io or .shop are treated alike. A country ending such as .de or .co.uk tells Google the site is aimed at that country, which helps only if that's who you serve. Google's guide to multi-regional sites covers when that matters.",
      "So we never score your domain name or its ending."
    ],
    sources: [
      { label: "Google SEO Starter Guide", href: `${GOOGLE}/docs/fundamentals/seo-starter-guide` },
      {
        label: "Google: managing multi-regional and multilingual sites",
        href: `${GOOGLE}/docs/specialty/international/managing-multi-regional-sites`
      }
    ],
    instead:
      "We check that the site is served over HTTPS and, if you serve several countries or languages, that your hreflang tags point the right people at the right pages.",
    checks: ["Page is not served over HTTPS", "Hreflang annotations are missing return links"],
    guard: { pattern: /exact.match domain|domain age|top.level domain|\bTLD\b/i, severities: [] }
  },
  {
    id: "sitemap-priority",
    myth: "Set priority and changefreq in your sitemap so Google crawls the important pages first.",
    why: [
      "Google says it ignores the priority and changefreq values in a sitemap. It does use lastmod, but only when the date is consistently accurate.",
      "Tuning those two fields is busywork, so we don't ask you to add, remove or adjust them. Our free sitemap generator leaves them out."
    ],
    sources: [
      { label: "Google: build and submit a sitemap", href: `${GOOGLE}/docs/crawling-indexing/sitemaps/build-sitemap` }
    ],
    instead:
      "We check the parts Google reads: that the sitemap loads, lists your indexable pages, stays under the size limit and carries dates you can trust.",
    checks: [
      "Sitemap can't be read",
      "Indexable pages are missing from the sitemap",
      "Sitemap is over the size limit",
      "AI Answer Readiness: sitemap dates can't be trusted"
    ],
    guard: { pattern: /changefreq|sitemap priority/i, severities: [] }
  },
  {
    id: "toxic-links",
    myth: "You should disavow every low-quality link and keep your toxic score down.",
    why: [
      "Google's help page says to disavow only when you have a lot of spammy or paid links pointing at your site and they have caused, or are likely to cause, a manual action. For almost every site, Google ignores the junk links on its own.",
      "A toxic score is a third-party estimate. Google doesn't see it or use it, and disavowing links on its advice can throw away links that were helping.",
      "When a backlink import shows spammy-looking links, our report says that there's usually nothing to do and tells you when a disavow is actually warranted."
    ],
    sources: [
      {
        label: "Search Console Help: disavow links to your site",
        href: "https://support.google.com/webmasters/answer/2648487"
      },
      { label: "Google spam policies: link spam", href: `${GOOGLE}/docs/essentials/spam-policies` }
    ],
    instead:
      "We look for link problems that really hurt: hidden links to spam sites that signal a hacked site, and your own broken or redirecting internal links.",
    checks: [
      "Hidden links to spam sites, a sign the site was hacked",
      "Spammy-looking backlinks: usually nothing to do",
      "Redirecting internal links"
    ],
    guard: { pattern: /disavow|toxic/i, severities: [] }
  },
  {
    id: "ai-content",
    myth: "Google penalises content because AI wrote it.",
    why: [
      "Google's guidance is that it rewards helpful, reliable content however it was made. Using automation to churn out pages mainly to rank is spam, but that is about the purpose, not the tool.",
      "AI detectors are unreliable, and a score from one says nothing about whether the page helps the reader. We don't run one."
    ],
    sources: [
      {
        label: "Google Search Central blog: guidance about AI-generated content",
        href: `${GOOGLE}/blog/2023/02/google-search-and-ai-content`
      },
      {
        label: "Google: creating helpful, people-first content",
        href: `${GOOGLE}/docs/fundamentals/creating-helpful-content`
      }
    ],
    instead:
      "We flag what makes any copy weak, whoever wrote it: stock phrases that could sit on a competitor's page, claims with nothing behind them, and pages that never get to the point.",
    checks: [
      "Boilerplate content reads as AI-written",
      "AI Answer Readiness: claims with no facts behind them",
      "Opening content delays the answer"
    ],
    guard: { pattern: /ai detect|detected as ai|ai-generated (?:text|content|copy|pages)/i, severities: [] }
  },
  {
    id: "llms-txt",
    myth: "An llms.txt file helps you rank in Google or show up in AI Overviews.",
    why: [
      "Google says there are no extra requirements or special files needed to appear in AI Overviews or AI Mode. The same crawling and indexing basics apply.",
      "llms.txt is an optional file some AI tools read to find your key pages. We do look for it, as a low-priority notice in AI answer readiness, and we say plainly that a missing one is not a ranking, visibility or citation failure."
    ],
    sources: [
      {
        label: "Google: optimizing for generative AI features",
        href: `${GOOGLE}/docs/fundamentals/ai-optimization-guide`
      }
    ],
    instead:
      "We check what decides whether AI search can read you at all: whether its crawlers are allowed in, and whether your text is there without JavaScript.",
    checks: [
      "AI Answer Readiness: AI search crawlers blocked in robots.txt",
      "AI Answer Readiness: CDN or firewall turns AI crawlers away",
      "AI Answer Readiness: optional llms.txt is not reachable"
    ],
    guard: { pattern: /llms\.txt/i, severities: ["notice"] }
  }
];
