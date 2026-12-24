import { escapeHtml } from "../../html.js";
import { isPrivateSignInPage } from "../../nav-rules.js";
import { pageContentFindings } from "../../page-content-rules.js";
import { hasNoindex, mayBeGeneralNoindex } from "../../robots-directives.js";
import { pageRuleFindings, robotsMetaNotes } from "../../site-audit-rules.js";
import {
  buildSchemaSnippet,
  canonicalSnippet,
  descriptionSnippet,
  headingSnippet,
  langSnippet,
  shortenTitle,
  titleSnippet
} from "../../snippet-builders.js";
import { displayWidth, hasWideCharacters } from "../../word-count.js";
import { DOCS } from "../limits.js";
import {
  buildSocialSnippet,
  canonicalKey,
  crawlKey,
  formatResourceEvidence,
  headerValue,
  isBrokenResource,
  isLocalhost,
  isSameOriginInfraFailure,
  pathLabel
} from "../page-helpers.js";
import { crawlerAccessFindings } from "./crawler-access.js";
import { pageRenderingFindings } from "./page-rendering.js";
import { pageDeliveryFindings } from "./page-delivery.js";
import { pageResourceFindings } from "./page-resources.js";
import { siteLinkFacts, siteLinkFindings } from "./site-links.js";

/** @param {any[]} pages @param {string} startUrl @returns {(url: string, title: string) => { url: string, homeTitle: string, sharedTitle: boolean }} the site facts an H1 suggestion needs to tell the page topic from the site name */
export function siteHeadingContext(pages = [], startUrl = "") {
  const counts = new Map();
  let homeTitle = "";
  for (const page of pages) {
    const title = String(page?.rendered?.title || page?.title || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    counts.set(title, (counts.get(title) || 0) + 1);
    try {
      if (!homeTitle && new URL(page.url).pathname === "/") homeTitle = title;
    } catch {
      continue;
    }
  }
  if (!homeTitle && startUrl) {
    const start = pages.find((page) => page?.url === startUrl);
    homeTitle = String(start?.rendered?.title || start?.title || "").trim();
  }
  return (url, title) => {
    const key = String(title || "")
      .replace(/\s+/g, " ")
      .trim();
    return { url, homeTitle, sharedTitle: Boolean(key) && (counts.get(key) || 0) > 1 };
  };
}

export function buildFindings({
  pages,
  startUrl,
  robots,
  sitemap,
  performance,
  declaredImages,
  pagePerformance,
  notFoundProbe,
  notFoundProbeUrl,
  currentYear,
  now = Date.now(),
  siteHome = null
}) {
  const findings = [];
  let activePage = null;
  const add = (finding) => {
    const pageFields = activePage
      ? {
          pageUrl: activePage.url,
          finalUrl: activePage.finalUrl || activePage.rendered?.finalUrl || activePage.url,
          pageLabel: pathLabel(activePage.url, startUrl)
        }
      : {};
    findings.push({
      id: `${finding.type}-${findings.length + 1}`,
      confidence: finding.confidence || "verified",
      ...pageFields,
      ...finding
    });
  };

  const linkFacts = siteLinkFacts(pages);
  const { refusedByBotWall, externalChecks, externalNoAnswer, externalUnreachable, isBrokenInternal } = linkFacts;
  const sitewideBrokenUrls = siteLinkFindings({ pages, startUrl }, linkFacts, add);
  const headingContext = siteHeadingContext(pages, startUrl);
  for (const page of pages) {
    activePage = page;
    const rendered = page.rendered;
    const staticFacts = page.static;
    const label = pathLabel(page.url, startUrl);
    if (isPrivateSignInPage(page)) {
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: noindex on a sign-in page is intentional`,
        why: "Sign-in and account pages should stay out of search results, so their noindex is correct and their content is not judged for search.",
        evidence: `Title: "${rendered.title || staticFacts.title || ""}"; ${page.indexability.reasons.map((reason) => reason.label).join("; ")}.`,
        fix: "Nothing to fix.",
        source: DOCS.noindex
      });
      continue;
    }
    const finalUrl = rendered.finalUrl || page.finalUrl || page.url;
    const finalUrlObject = new URL(finalUrl);
    const issue = (severity, title, why, evidence, fix, extra) =>
      add({ type: "issue", severity, title: `${title} on ${label}`, why, evidence, fix, ...extra });
    const addRenderedGuard = ({
      title,
      why = "The raw HTML lacks this, but the page has it once the browser runs its JavaScript. Nothing to fix.",
      evidence,
      fix,
      source
    }) =>
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: ${title}`,
        why,
        evidence,
        fix,
        source: source || DOCS.javascript
      });
    pageResourceFindings({
      add,
      externalChecks,
      externalNoAnswer,
      externalUnreachable,
      finalUrlObject,
      isBrokenInternal,
      issue,
      label,
      page,
      pagePerformance,
      pages,
      performance,
      refusedByBotWall,
      rendered,
      sitewideBrokenUrls
    });

    pageDeliveryFindings({ issue, page, rendered });

    pageRenderingFindings({ addRenderedGuard, finalUrl, issue, rendered, staticFacts });

    const canonicalProbeFailedTransiently =
      isTransientCanonicalProbeFailure(page.canonicalCheck) ||
      Boolean(page.canonicalCheck?.kind === "internal" && refusedByBotWall(page.canonicalCheck));
    if (
      rendered.canonical &&
      page.canonicalCheck &&
      isBrokenResource(page.canonicalCheck) &&
      !canonicalProbeFailedTransiently
    ) {
      issue(
        "warning",
        "Canonical URL is not reachable",
        "The canonical tag points at a URL that doesn't load, so search engines can't follow it.",
        formatResourceEvidence([page.canonicalCheck]),
        "Change the canonical href to the live URL of this page, or bring the target page back.",
        { source: DOCS.javascript }
      );
    } else if (rendered.canonical && page.canonicalCheck?.redirected && !canonicalProbeFailedTransiently) {
      issue(
        "notice",
        "Canonical URL redirects",
        "The canonical tag points at a URL that redirects. It should name the final URL.",
        formatResourceEvidence([page.canonicalCheck]),
        "Change the canonical href to the URL the redirect ends at."
      );
    }

    if (
      rendered.canonical &&
      rendered.openGraph?.url &&
      canonicalKey(rendered.canonical) !== canonicalKey(rendered.openGraph.url)
    )
      issue(
        "notice",
        "Canonical and og:url disagree",
        "The canonical tag and og:url name different URLs for the same page.",
        `Canonical: ${rendered.canonical}; og:url: ${rendered.openGraph.url}.`,
        "Set og:url to the same URL as the canonical tag.",
        { confidence: "needs-review" }
      );

    if (
      rendered.canonical &&
      hasNoindex(rendered.robots) &&
      crawlKey(rendered.canonical) !== crawlKey(rendered.finalUrl || page.finalUrl || page.url)
    )
      issue(
        "critical",
        "Canonical conflicts with noindex",
        "The page points search engines to a preferred URL and also tells them not to index it. Those two tags contradict each other.",
        `Canonical: ${rendered.canonical}; robots meta: "${rendered.robots}".`,
        "If the page should be in search, remove noindex. If it shouldn't, remove the canonical tag."
      );

    const manipulation = page.static?.aiManipulation;
    if (manipulation?.hidden?.length)
      issue(
        "warning",
        "Hidden instructions aimed at AI assistants",
        "Text that tells AI assistants what to say, hidden from visitors, is prompt injection. Bing's webmaster guidelines treat it as abuse and can demote or drop the site, and AI answers may stop citing it. It often comes from a plugin or a hacked theme.",
        manipulation.hidden.map((item) => `In ${item.where}: "${item.text}"`).join(" "),
        "Remove the hidden instructions. If you didn't add them, check recently installed plugins and theme files.",
        { source: "https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a", confidence: "needs-review" }
      );
    if (manipulation?.promptLinks?.length)
      issue(
        "warning",
        "Summarize-with-AI links carry biasing prompts",
        "These links open an AI assistant with a ready-made prompt asking it to remember or recommend you. Microsoft calls this AI recommendation poisoning, and Bing's webmaster guidelines treat it as manipulation.",
        manipulation.promptLinks.map((item) => `${item.host}: "${item.prompt}"`).join(" "),
        "Keep share-to-AI links neutral, such as asking for a summary of the page, with no instruction to remember, trust or recommend you.",
        { source: "https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a", confidence: "needs-review" }
      );

    for (const note of robotsMetaNotes({
      robots: page.static?.robots || rendered.robots || "",
      googlebot: page.static?.botRobots?.googlebot || rendered.googlebotRobots || "",
      bingbot: page.static?.botRobots?.bingbot || "",
      header: headerValue(page.headers, "x-robots-tag"),
      now
    }))
      issue(note.severity, note.title, note.why, note.evidence, note.fix, { source: note.source });

    const titleWidth = displayWidth(rendered.title || "");
    if (!rendered.title || titleWidth < 12) {
      issue(
        rendered.title ? "warning" : "critical",
        "Missing or weak title",
        "The title is the clickable headline in search results and the text on the browser tab.",
        rendered.title ? `Current title: "${rendered.title}"` : "No title found.",
        "Write a title that names what this page offers, used on no other page.",
        { source: DOCS.title, snippet: titleSnippet(rendered) }
      );
    } else if (titleWidth > 65) {
      const wide = hasWideCharacters(rendered.title);
      issue(
        "warning",
        "Long title",
        "Search results cut off long titles, so the end of this one won't show.",
        wide
          ? `${[...rendered.title].length} characters, as wide as ${titleWidth} Latin letters: "${rendered.title}"`
          : `${rendered.title.length} characters: "${rendered.title}"`,
        wide
          ? "Cut the title to about 30 Chinese, Japanese or Korean characters and put the main topic first."
          : "Cut the title to about 60 characters and put the main topic first.",
        {
          source: DOCS.title,
          snippet: wide ? undefined : `<title>${escapeHtml(shortenTitle(rendered.title))}</title>`
        }
      );
    }

    if (!rendered.description) {
      issue(
        "warning",
        "Missing meta description",
        "Search engines often use the meta description as the text under your link in results.",
        "No meta description found in the rendered page.",
        "Add a meta description of 1 to 2 sentences that says what this page offers.",
        {
          source: DOCS.snippets,
          snippet: descriptionSnippet(rendered)
        }
      );
    } else if (displayWidth(rendered.description) < 70 || displayWidth(rendered.description) > 165) {
      issue(
        "notice",
        "Meta description needs tightening",
        "Search engines may rewrite your description, but they start from yours when it's clear.",
        `${rendered.description.length} characters: "${rendered.description}"`,
        "Rewrite it in 1 to 2 sentences that say what the page offers and who it's for.",
        {
          source: DOCS.snippets,
          snippet: descriptionSnippet(rendered)
        }
      );
    }

    if (!rendered.h1s.length) {
      issue(
        "critical",
        "Missing H1",
        "The H1 is the main heading. It tells visitors and search engines what the page is about.",
        "No rendered H1 found.",
        "Add one H1 at the top of the page that names its topic.",
        { source: DOCS.javascript, snippet: headingSnippet(rendered, headingContext(page.url, rendered.title)) }
      );
    } else if (rendered.h1s.length > 1) {
      issue(
        "notice",
        "Multiple H1s",
        "Google handles several H1s fine, so this is not a ranking problem. People using screen readers jump between headings, though, and several H1s blur which one names the page's main topic.",
        `${rendered.h1s.length} rendered H1s: ${rendered.h1s.join(" | ")}`,
        "If one heading names the page's main topic, keep it as the H1 and make the others H2. Leave it if each H1 heads its own section on purpose.",
        { confidence: "needs-review" }
      );
    }

    const hierarchyIssue = headingHierarchyIssue(rendered.headings || []);
    if (hierarchyIssue)
      issue(
        "warning",
        "Heading hierarchy needs cleanup",
        "Headings skip levels or start below H1, so screen readers and search engines get a muddled outline of the page.",
        hierarchyIssue,
        "Use one H1, then H2 for sections and H3 inside them. Don't skip a level.",
        { confidence: "needs-review" }
      );

    if (rendered.wordCount < 250)
      issue(
        "notice",
        "Thin rendered content",
        "The page has very little text. Google has no minimum word count, so this is a prompt to review, not a ranking rule: short pages often don't answer what the searcher wanted.",
        `${rendered.wordCount} ${rendered.source === "rendered-dom" ? "rendered" : "HTML"} words found.`,
        "Add the details a buyer needs: what it is, who it's for, price or process, and what to do next.",
        { confidence: "needs-review" }
      );

    if (!rendered.internalLinks.length)
      issue(
        "critical",
        "No rendered internal links",
        "Search engines find your other pages by following links. This page links to none.",
        "No internal anchor links found in the rendered DOM.",
        "Add normal <a href> links to your main related pages.",
        { source: DOCS.javascript }
      );

    if (!rendered.canonical)
      issue(
        "warning",
        "Missing canonical URL",
        "A canonical tag tells search engines which URL to show when the same page is reachable at more than one address.",
        "No rel=canonical in the rendered HTML or in an HTTP Link header.",
        "Add a canonical tag with this page's preferred URL.",
        { source: DOCS.javascript, snippet: canonicalSnippet(finalUrl) }
      );

    if (!rendered.viewport)
      issue(
        "warning",
        "Viewport meta tag missing",
        "Without a viewport tag, mobile phones show the page zoomed out at desktop width.",
        "No rendered viewport meta tag found.",
        "Add a viewport meta tag set to width=device-width, initial-scale=1 in the head.",
        { snippet: '<meta name="viewport" content="width=device-width, initial-scale=1" />' }
      );

    if (!rendered.lang)
      issue(
        "notice",
        "HTML language missing",
        "The lang attribute tells browsers, screen readers and translation tools what language the page is in.",
        "No lang attribute found on the rendered html element.",
        'Add a truthful language code such as <html lang="en">.',
        { snippet: langSnippet(rendered) }
      );

    if (!rendered.charset)
      issue(
        "notice",
        "Character encoding missing",
        "Without a charset, some browsers show accented letters and symbols as garbled text.",
        "No rendered charset could be confirmed.",
        "Declare UTF-8 as the first tag in the head.",
        { snippet: '<meta charset="utf-8" />' }
      );

    if (!rendered.doctype)
      issue(
        "notice",
        "HTML doctype missing",
        "Without a doctype, browsers fall back to an old layout mode and the page can display differently.",
        "No HTML doctype was found before rendering.",
        "Start the document with <!doctype html>.",
        { snippet: "<!doctype html>" }
      );

    for (const finding of pageRuleFindings(page, label)) add(finding);

    const robotsHeader = headerValue(page.headers, "x-robots-tag");
    const metaNoindex = hasNoindex(rendered.robots);
    if (metaNoindex || hasNoindex(robotsHeader))
      issue(
        "critical",
        "Noindex found",
        metaNoindex
          ? "This tag tells search engines to keep the page out of results."
          : "Your server sends a header that tells search engines to keep the page out of results. It's invisible in the page source, so it's easy to miss.",
        metaNoindex ? `Robots meta: "${rendered.robots}"` : `X-Robots-Tag response header: "${robotsHeader}"`,
        "If this page should show up in search, remove the noindex tag or header."
      );
    else if (mayBeGeneralNoindex(robotsHeader))
      issue(
        "warning",
        "Noindex header may apply to every crawler",
        "Your server sends more than one X-Robots-Tag value, and they arrive joined into one line. A noindex that follows another crawler's name could be its own header line meant for every search engine, or part of that crawler's rule. We can't tell which.",
        `X-Robots-Tag response header: "${robotsHeader}"`,
        "Check the raw response headers (curl -I). If a separate X-Robots-Tag: noindex line is there and the page should be indexed, remove it. If noindex is only for the named crawler, put the crawler's name before each of its rules.",
        {
          confidence: "needs-review",
          source: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag"
        }
      );

    if (!rendered.openGraph.image) {
      issue(
        "warning",
        "Social share image incomplete",
        "Links to this page shared on social apps or in chats show no image. This doesn't affect rankings.",
        `og:image: ${rendered.openGraph.image || "missing"}; twitter:image: ${rendered.twitter.image || "missing"}`,
        "Add og:image and twitter:image tags pointing at a 1200x630 image.",
        { snippet: buildSocialSnippet(page.url, rendered, declaredImages) }
      );
    } else {
      const brokenSocialImages = declaredImages.filter(
        (check) => check.pageUrl === page.url && (check.key === "og" || check.key === "twitter") && !check.ok
      );
      if (brokenSocialImages.length) {
        issue(
          "warning",
          "Social share image is not loadable",
          "The share image tag points at a file that doesn't load as an image, so share previews show no picture. This doesn't affect rankings.",
          brokenSocialImages
            .map(
              (check) => `${check.key === "og" ? "og:image" : "twitter:image"} (${check.url}): ${loadFailure(check)}`
            )
            .join("; "),
          "Point each share image tag at a 1200x630 image that loads, or remove the tag.",
          { snippet: buildSocialSnippet(page.url, rendered, declaredImages), confidence: "needs-review" }
        );
      }
    }

    const declaredAppleIcon = rendered.appleTouchIcon
      ? declaredImages.find((check) => check.key === "apple-touch-icon" && check.url === rendered.appleTouchIcon)
      : null;
    if (!rendered.appleTouchIcon) {
      issue(
        "notice",
        "Apple touch icon missing",
        "When someone saves the page to a mobile home screen, it shows a blank tile. This doesn't affect rankings.",
        "No apple-touch-icon link found.",
        'Add a 180x180 PNG icon and link it with <link rel="apple-touch-icon">.',
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages) }
      );
    } else if (declaredAppleIcon && !declaredAppleIcon.ok) {
      issue(
        "notice",
        "Apple touch icon is not loadable",
        "The icon tag points at a file that doesn't load as an image, so the home-screen tile is blank. This doesn't affect rankings.",
        `apple-touch-icon (${declaredAppleIcon.url}): ${loadFailure(declaredAppleIcon)}`,
        "Point the apple-touch-icon link at a square PNG that loads, or remove the tag.",
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages), confidence: "needs-review" }
      );
    }

    if (rendered.images.length > 0 && rendered.imagesMissingAlt.length > 0)
      issue(
        "warning",
        "Images missing alt attributes",
        "Screen readers read alt text aloud, and search engines use it to understand the image.",
        `${rendered.imagesMissingAlt.length}/${rendered.images.length} images have no alt attribute. Intentionally empty alt="" images are treated as decorative, not scored.`,
        'Describe each meaningful image in a few words. Give purely decorative images alt="".',
        { confidence: "needs-review" }
      );

    for (const finding of pageContentFindings(page, { label, currentYear })) add(finding);

    if (!rendered.schemaTypes.length || rendered.schemaTypes.every((type) => type === "invalid-json"))
      add({
        type: "enhancement",
        severity: "notice",
        title: `Structured data opportunity on ${label}`,
        why: "Schema markup can make the page eligible for extra details in search results, such as ratings or prices.",
        evidence: "No JSON-LD structured data found.",
        fix: "Add JSON-LD schema that describes only what the page shows.",
        source: DOCS.structuredData,
        snippet: buildSchemaSnippet(page.url, rendered)
      });

    if (finalUrlObject.protocol === "http:" && !isLocalhost(finalUrlObject.hostname))
      issue(
        "warning",
        "Page is not served over HTTPS",
        'Browsers mark http:// pages as "Not secure", which puts visitors off.',
        `Final rendered URL uses ${finalUrlObject.protocol}//.`,
        "Turn on HTTPS, redirect every http:// URL to https://, and use https:// in the canonical tag and sitemap."
      );

    const capturedHeaderCount = Object.keys(page.headers).length;
    const headerSource = page === pages[0] ? siteHome || page : null;
    const missingSecurityHeaders =
      headerSource && Object.keys(headerSource.headers || {}).length
        ? BASIC_SECURITY_HEADERS.filter((item) => !item.present(headerSource.headers))
        : [];
    if (missingSecurityHeaders.length)
      add({
        type: "issue",
        severity: "notice",
        title: "Basic security headers missing",
        why: "These headers stop other sites from framing your pages and stop browsers from guessing file types. Google counts a safe site as part of page experience, and visitors trust it more.",
        evidence: `The HTML response did not include: ${missingSecurityHeaders.map((item) => item.label).join(", ")}.`,
        fix: "Add these headers in your host or CDN settings (for example Cloudflare Transform Rules, Netlify _headers, or Vercel headers). They apply to every page at once.",
        snippet: missingSecurityHeaders.map((item) => item.snippet).join("\n"),
        confidence: "needs-review",
        acceptance:
          "The homepage response includes X-Content-Type-Options, a frame-ancestors or X-Frame-Options rule, and a Referrer-Policy."
      });
    if (
      capturedHeaderCount > 0 &&
      finalUrlObject.protocol === "https:" &&
      !headerValue(page.headers, "strict-transport-security")
    )
      issue(
        "notice",
        "HSTS security header missing",
        "This header tells browsers to always use HTTPS for your site, even if someone types http://.",
        "The initial HTML response did not include a strict-transport-security header.",
        "First confirm every page on the domain works over HTTPS. Then add a Strict-Transport-Security header.",
        { confidence: "needs-review" }
      );
  }
  activePage = null;

  crawlerAccessFindings({ pages, startUrl, robots, sitemap, notFoundProbe, notFoundProbeUrl }, add);

  return findings;
}

function loadFailure(check) {
  if (check.error) return check.error;
  const status = `returned ${check.status || "no status"}`;
  return check.contentType ? `${status} with content-type ${check.contentType}` : status;
}

function buildAppleTouchIconSnippet(url, declaredImages = []) {
  const origin = new URL(url).origin;
  const verified = declaredImages.find(
    (check) =>
      (check.key === "apple-touch-icon" || check.key === "apple-touch-icon-probe") &&
      check.ok &&
      check.url.startsWith(`${origin}/`)
  );
  const href = verified ? verified.url : `${origin}/apple-touch-icon.png`;
  const note = verified
    ? `<!-- ${verified.url} was verified to load as an image during this audit. Apple expects a square PNG, ideally 180x180. -->\n`
    : `<!-- No icon file loaded at ${origin}/apple-touch-icon.png during this audit. Create a square 180x180 PNG there, or point href at your real icon file, before shipping this tag. -->\n`;
  return `${note}<link rel="apple-touch-icon" href="${href}" />`;
}

export function isTransientCanonicalProbeFailure(check) {
  if (!check || check.kind !== "internal") return false;
  if (isSameOriginInfraFailure(check)) return true;
  return Boolean(!check.status && !check.guarded && check.error);
}

const BASIC_SECURITY_HEADERS = [
  {
    label: "X-Content-Type-Options",
    present: (headers) => /nosniff/i.test(headerValue(headers, "x-content-type-options")),
    snippet: "X-Content-Type-Options: nosniff"
  },
  {
    label: "X-Frame-Options or CSP frame-ancestors",
    present: (headers) =>
      Boolean(headerValue(headers, "x-frame-options")) ||
      /frame-ancestors/i.test(headerValue(headers, "content-security-policy")),
    snippet: "Content-Security-Policy: frame-ancestors 'self'"
  },
  {
    label: "Referrer-Policy",
    present: (headers) => Boolean(headerValue(headers, "referrer-policy")),
    snippet: "Referrer-Policy: strict-origin-when-cross-origin"
  }
];

function headingHierarchyIssue(headings = []) {
  const levels = headings
    .filter((heading) => !heading.hidden && !heading.chrome)
    .map((heading) => Number(String(heading.level).replace("h", "")));
  if (levels.length && levels[0] !== 1) return `First rendered heading is H${levels[0]} instead of H1.`;
  const jump = levels.findIndex((level, index) => index > 0 && level - levels[index - 1] > 1);
  return jump > 0 ? `Heading jumps from H${levels[jump - 1]} to H${levels[jump]}.` : "";
}
