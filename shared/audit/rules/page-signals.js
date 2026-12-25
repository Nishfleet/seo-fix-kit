import { hasNoindex } from "../../robots-directives.js";
import { robotsMetaNotes } from "../../site-audit-rules.js";
import { DOCS } from "../limits.js";
import {
  canonicalKey,
  crawlKey,
  formatResourceEvidence,
  headerValue,
  isBrokenResource,
  isSameOriginInfraFailure
} from "../page-helpers.js";

/** @param {import("../types").ResourceCheck | null | undefined} check */
export function isTransientCanonicalProbeFailure(check) {
  if (!check || check.kind !== "internal") return false;
  if (isSameOriginInfraFailure(check)) return true;
  return Boolean(!check.status && !check.guarded && check.error);
}

/** @description One page's canonical and trust findings: the canonical target's status and redirects, a canonical pointing off-site, hidden text or prompt links aimed at AI, and robots meta notes. They come right after the page's raw-against-rendered findings, in this order.
 * @param {{ issue: import("../types").AddIssue, now?: number, page: import("../types").CrawledPage, refusedByBotWall: (check: import("../types").ResourceCheck) => boolean, rendered: import("../types").RenderedPageFacts }} context */
export function pageSignalFindings({ issue, now, page, refusedByBotWall, rendered }) {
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
}
