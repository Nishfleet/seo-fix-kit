import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../Icon.jsx";
import { OPEN_SHORTCUTS_EVENT } from "../../lib/shortcuts.js";

const HELP_DOCS = [
  { slug: "first-audit", title: "Run your first audit", words: "start begin new scan crawl check" },
  {
    slug: "verify-site",
    title: "Verify that you own a site",
    words: "verification ownership dns txt meta claim domain"
  },
  { slug: "read-report", title: "Read a report", words: "score problems findings severity evidence" },
  { slug: "share-report", title: "Share a report, download a PDF or export CSV", words: "share link pdf csv export" },
  { slug: "fix-files", title: "Download the fix files", words: "fix pack download zip code developer prompt" },
  { slug: "cms-fixes", title: "Apply fixes in your CMS", words: "wordpress shopify webflow wix cms plugin" },
  {
    slug: "github-pull-requests",
    title: "Get the fixes as a GitHub pull request",
    words: "github pull request pr git"
  },
  { slug: "google-search-console", title: "Connect Search Console and Google Analytics", words: "google gsc ga4" },
  {
    slug: "monitoring-and-alerts",
    title: "Weekly checks, uptime and alerts",
    words: "monitor weekly uptime slack email"
  },
  { slug: "ai-visibility", title: "Track your brand in AI answers", words: "ai chatgpt perplexity gemini citations" },
  { slug: "rank-tracking", title: "Track rankings and keyword volumes", words: "rank position keywords serp volume" },
  { slug: "client-reporting", title: "Run client reporting", words: "client agency scheduled report portal" },
  { slug: "agency-white-label", title: "White label your reports", words: "white label branding logo agency" },
  { slug: "teammates", title: "Invite teammates", words: "team seats invite role workspace" },
  { slug: "plans", title: "Plans and what they unlock", words: "pricing plan upgrade pro agency" },
  { slug: "billing", title: "Manage billing, cancel or pause your plan", words: "invoice receipt cancel card payment" },
  { slug: "api-keys", title: "API keys and the REST API", words: "api key token rest developer" },
  { slug: "webhooks", title: "Webhooks", words: "webhook events signature zapier" },
  { slug: "mcp", title: "Use SEO Fix Kit in your AI assistant (MCP)", words: "mcp claude cursor codex agent" }
];

const POPULAR = ["first-audit", "read-report", "fix-files", "share-report"];
const ITEMS = "input, a[href], button:not([disabled])";

/** @param {string} query */
function matchHelpDocs(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return HELP_DOCS.filter((doc) => POPULAR.includes(doc.slug));
  return HELP_DOCS.filter((doc) => {
    const text = `${doc.title} ${doc.words} ${doc.slug}`.toLowerCase();
    return words.every((word) => text.includes(word));
  }).slice(0, 6);
}

/** @param {{
 *   trigger: import("react").RefObject<HTMLButtonElement | null>,
 *   onClose: (returnFocus: boolean) => void,
 *   onContact: () => void
 * }} props
 */
export function HelpMenu({ trigger, onClose, onContact }) {
  const [query, setQuery] = useState("");
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));
  const field = useRef(/** @type {HTMLInputElement | null} */ (null));
  const titleId = useId();
  const docs = matchHelpDocs(query);
  const trimmed = query.trim();
  useEffect(() => {
    field.current?.focus();
    const onPointer = (event) => {
      const target = /** @type {Node} */ (event.target);
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) onClose(false);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose(true);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, trigger]);
  const onKeyDown = (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...(panel.current?.querySelectorAll(ITEMS) || [])];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(/** @type {Element} */ (document.activeElement));
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = items[(index + step + items.length) % items.length];
    if (next instanceof HTMLElement) next.focus();
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div aria-labelledby={titleId} className="nl-help-menu" onKeyDown={onKeyDown} ref={panel} role="dialog">
      <h2 className="nl-help-title" id={titleId}>
        Help
      </h2>
      <form
        className="nl-help-search"
        onSubmit={(event) => {
          event.preventDefault();
          window.open(trimmed ? `/docs?q=${encodeURIComponent(trimmed)}` : "/docs", "_blank", "noopener");
          onClose(true);
        }}
        role="search"
      >
        <Icon name="search" size={16} />
        <input
          aria-label="Search help"
          autoComplete="off"
          name="q"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search help"
          ref={field}
          type="search"
          value={query}
        />
      </form>
      <p className="nl-help-label">{trimmed ? "Matching articles" : "Popular articles"}</p>
      <ul className="nl-help-docs">
        {docs.map((doc) => (
          <li key={doc.slug}>
            <a className="nl-help-item" href={`/docs/${doc.slug}`} rel="noopener" target="_blank">
              {doc.title}
            </a>
          </li>
        ))}
        {trimmed && (
          <li>
            <a
              className="nl-help-item nl-help-all"
              href={`/docs?q=${encodeURIComponent(trimmed)}`}
              rel="noopener"
              target="_blank"
            >
              <Icon name="search" size={16} />
              <span>{`Search docs for “${trimmed}”`}</span>
            </a>
          </li>
        )}
      </ul>
      <nav aria-label="Help" className="nl-help-links">
        <a className="nl-help-item" href="/docs" rel="noopener" target="_blank">
          Docs
        </a>
        <button
          className="nl-help-item"
          onClick={() => {
            onClose(false);
            window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
          }}
          type="button"
        >
          Keyboard shortcuts
        </button>
        <a className="nl-help-item" href="/status" rel="noopener" target="_blank">
          Status
        </a>
      </nav>
      <button className="nl-help-item nl-help-contact" onClick={onContact} type="button">
        <Icon name="message" size={16} />
        <span>Contact us</span>
      </button>
    </div>
  );
}
