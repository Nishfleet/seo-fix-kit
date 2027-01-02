import { escapeHtml } from "../../html.js";
import { pageRuleFindings } from "../../site-audit-rules.js";
import {
  canonicalSnippet,
  descriptionSnippet,
  headingSnippet,
  langSnippet,
  shortenTitle,
  titleSnippet
} from "../../snippet-builders.js";
import { displayWidth, hasWideCharacters } from "../../word-count.js";
import { DOCS } from "../limits.js";
import { forCount } from "../../for-count.js";

/** @param {import("../types").PageHeading[]} headings */
function headingHierarchyIssue(headings = []) {
  const levels = headings
    .filter((heading) => !heading.hidden && !heading.chrome)
    .map((heading) => Number(String(heading.level).replace("h", "")));
  if (levels.length && levels[0] !== 1) return `First rendered heading is H${levels[0]} instead of H1.`;
  const jump = levels.findIndex((level, index) => index > 0 && level - levels[index - 1] > 1);
  return jump > 0 ? `Heading jumps from H${levels[jump - 1]} to H${levels[jump]}.` : "";
}

/** @description One page's on-page basics: title, description, H1, heading order, thin content, internal links, canonical, viewport, language, charset and doctype, then the site audit rules for the page. They come right after the page's canonical and trust findings, in this order.
 * @param {any} context */
export function pageBasicsFindings({ add, finalUrl, headingContext, issue, label, page, rendered }) {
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
        ? `${[...rendered.title].length} ${forCount([...rendered.title].length, "character", "characters")}, as wide as ${titleWidth} Latin ${forCount(titleWidth, "letter", "letters")}: "${rendered.title}"`
        : `${rendered.title.length} ${forCount(rendered.title.length, "character", "characters")}: "${rendered.title}"`,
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
      `${rendered.description.length} ${forCount(rendered.description.length, "character", "characters")}: "${rendered.description}"`,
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
      "notice",
      "Heading hierarchy needs cleanup",
      "Headings skip levels or start below H1, so screen-reader users, who move through a page by its headings, get a muddled outline. Google has said heading order isn't a ranking factor, so this is about readers, not rankings.",
      hierarchyIssue,
      "Use one H1, then H2 for sections and H3 inside them. Don't skip a level.",
      { confidence: "needs-review" }
    );

  if (rendered.wordCount < 250)
    issue(
      "notice",
      "Thin rendered content",
      "The page has very little text. Google has no minimum word count, so this is a prompt to review, not a ranking rule: short pages often don't answer what the searcher wanted.",
      `${rendered.wordCount} ${rendered.source === "rendered-dom" ? "rendered" : "HTML"} ${forCount(rendered.wordCount, "word", "words")} found.`,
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
}
