import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const src = new URL("../src/", import.meta.url);

const PUBLIC_SITE = /^(design\/new-look-site\.css|design\/site\.css|pages\/landing\.css|pages\/home\/)/;

/** @description Every rule that hides something in the signed-in app below some width, with how a phone still gets what
 * it hides. A column or button that is only on the desktop does not belong here: stack it instead. */
const STILL_REACHABLE = {
  "design/teaser-shape.css": {
    ':root[data-look="new"] .rnl-teaser-table tr > :is(th, td).rnl-teaser-col':
      ".rnl-row-meta repeats them under the title",
    ':root[data-look="new"] .rnl-teaser-table th:nth-child(3), :root[data-look="new"] .rnl-teaser-table td:nth-child(3)':
      ".rnl-row-meta repeats the area"
  },
  "components/command-menu-new.css": {
    ':root[data-look="new"] .command-nl .command-menu-foot .key-hint':
      "All shortcuts, beside it, lists the same keys under In search"
  },
  "app.css": {
    ".bulk-bar:not([data-open]) :is(.bulk-bar-field, .bulk-bar-due, .bulk-bar-messages, .bulk-bar-actions > :not(.text-button))":
      "the Actions button opens them",
    ".page-table": ".page-card-list draws the same rows and columns",
    ".progress-spark, .progress-first": "the score and change stay; the history is on the report the row opens",
    ".app-account-who": "the More sheet names the account",
    ".app-jump": "the tab bar has Search"
  },
  "styles.css": { ".app-sidebar nav a .icon": "the link keeps its name" },
  "components/chart-notes.css": { ".spark-notes": "the notes are listed in a disclosure under the card" },
  "design/app-ledger.css": {
    ".app-sidebar nav.app-nav, .app-sidebar .app-account": "the tab bar and its More sheet",
    "body:has(.app-more) #sfk-chat": "covered by the open More sheet",
    "body:has(.app-tabbar) #sfk-chat .sfk-chat-toggle": "Chat with us is in the More sheet"
  },
  "design/new-look.css": {
    ':root[data-look="new"] .app-shell .bulk-bar:not([data-open]) .bulk-bar-row > :is(.bulk-bar-field, .bulk-bar-due)':
      "the Actions button opens them",
    ':root[data-look="new"] .app-sidebar .nl-account': "the More sheet",
    ':root[data-look="new"] .nl-wide-only':
      "Sites repeats the weekly check under the name; trend, H1, words and page counts are on the site or report",
    ':root[data-look="new"] .nl-topbar': "Search is in the tab bar and Help in the More sheet",
    ':root[data-look="new"] .nl-skel-page .nl-skel-card + .nl-skel-card': "loading shape",
    ':root[data-look="new"] .nl-skel-page .nl-skel-map-row:nth-child(n + 4)': "loading shape",
    ':root[data-look="new"] .nl-skel-side': "loading shape",
    ':root[data-look="new"] .nl-skel-hero .nl-skel-map-all': "loading shape",
    ':root[data-look="new"] .nl-skel-score-bar, :root[data-look="new"] .nl-skel-score-steps': "loading shape",
    ':root[data-look="new"] .nl-skel-report .nl-skel-map-row:nth-child(n + 4)': "loading shape"
  },
  "design/score-card-shape.css": {
    ':root[data-look="new"] .rnl-hero .rnl-fixes-wide': "the Fixed tab lists the fixes"
  },
  "pages/billing/settings.css": {
    ':root[data-look="new"] .settings-panel .app-table-headrow.app-table-row-security':
      "column headings; each row names the device and repeats the other two under it",
    ".app-table-row-security > :nth-child(2), .app-table-row-security > :nth-child(3)":
      ".security-phone-facts repeats both under the name",
    ':root[data-look="new"] .settings-panel .app-table-row-security > :nth-child(2), :root[data-look="new"] .settings-panel .app-table-row-security > :nth-child(3)':
      ".security-phone-facts repeats both under the name"
  },
  "pages/beta/agency.css": {
    ".agency-table-head": "column headings, hidden from screen readers too",
    ".agency-client-row > :nth-child(3), .agency-client-row > :nth-child(4)": "the client's panel",
    ".agency-client-flag:empty": "empty",
    ':root[data-look="new"] .agency-nl-clients .agency-nl-trend': "the client's panel draws the history",
    ':root[data-look="new"] .agency-nl-table :is(.agency-nl-trend, .agency-nl-portal, .agency-nl-order), :root[data-look="new"] .agency-nl-clients .agency-nl-date':
      "the client's panel",
    ':root[data-look="new"] .agency-nl-host': "the proposal the title opens lists its fixes",
    ':root[data-look="new"] .agency-nl-prospects :is(.agency-nl-wide, .agency-nl-top)':
      "need sits under the name; the report the name opens has the problems",
    ':root[data-look="new"] .agency-nl-proposals :is(th, td):nth-child(2), :root[data-look="new"] .agency-nl-proposals :is(th, td):nth-child(3), :root[data-look="new"] .agency-nl-proposals :is(th, td):nth-child(4)':
      ".agency-nl-phone-sub repeats them under the title"
  },
  "pages/beta/ai-visibility-feel.css": {
    ':root[data-look="new"] .aiv-page .aiv-nl-table tbody tr > td.aiv-instead[data-empty]': "empty"
  },
  "pages/beta/ai-visibility-page.css": {
    ".aiv-qtable thead": "each cell carries its own label",
    ".aiv-instead:empty": "empty",
    ':root[data-look="new"] .aiv-nl-key': "each dot carries its own words"
  },
  "pages/beta/home-new.css": {
    ':root[data-look="new"] .nl-home-rowhead': "each row labels its own figures",
    ':root[data-look="new"] .nl-home-notrend': "a dash for no trend"
  },
  "pages/beta/home.css": {
    ".app-home .progress-open": "decoration inside the row's link",
    ".app-home .home-fix-cta": "decoration inside the row's link"
  },
  "pages/beta/reports-new.css": {
    ':root[data-look="new"] .rl-table .rl-sep': "punctuation",
    ':root[data-look="new"] .rl-table .rl-wide':
      ".rl-sub and .rl-job-sub repeat change, to fix and progress; page counts are on the report"
  },
  "pages/beta/sites-new.css": {
    ':root[data-look="new"] .nl-site-pages :is(col, th, td).nl-wide-only':
      "the H1 and words columns phones already leave to the report (.nl-wide-only), dropped a little wider",
    ':root[data-look="new"] .nl-sites-table .nl-sites-trend': "the site's page draws the history",
    ':root[data-look="new"] .app-site .site-connection-chevron': "decoration",
    ':root[data-look="new"] .app-site .site-setting > .nl-site-verify-art': "decoration"
  },
  "pages/beta/sites.css": {
    ".app-sites .sites-row-checked": "the site's page dates its last audit",
    ".app-site .site-source > summary .site-source-detail": "a description; the row opens the card itself"
  },
  "pages/report/report-new-look.css": {
    ':root[data-look="new"] .rnl-list-head': "column headings, hidden from screen readers too",
    ':root[data-look="new"] .rnl-row-sev, :root[data-look="new"] .rnl-row-area, :root[data-look="new"] .rnl-row-pages':
      ".rnl-row-meta repeats them under the title",
    ':root[data-look="new"] .rnl-issue-table .rnl-issue-page': "the problem's cell draws it underneath from data-label",
    ':root[data-look="new"] .rnl-checks .rnl-check-this': "the row's date matches the report's header",
    ':root[data-look="new"] .rnl-band-extra': "the All sections button",
    ':root[data-look="new"] .rnl-hero .rnl-bar, :root[data-look="new"] .rnl-hero .rnl-steps':
      "a picture of the gains each problem row states",
    ':root[data-look="new"] .rnl-checks .rnl-check-wide': ".rnl-check-phone repeats them under the date",
    ':root[data-look="new"] .report-layout .repair-proposal-row .proposal-actions:empty': "empty"
  },
  "pages/report/share-tab-new.css": {
    ':root[data-look="new"] .report-layout:has(:is(#report-tab-share[aria-selected="true"], #report-view-share)) > .nl-cols > .nl-side':
      "the side column is on the report's other tabs"
  }
};

/** @returns {string[]} the selectors a stylesheet hides inside a narrow-width query */
function hiddenWhenNarrow(css) {
  const found = [];
  const open = [];
  let text = "";
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (char === "{") {
      open.push(text.split(";").pop().replace(/\s+/g, " ").replaceAll("( ", "(").replaceAll(" )", ")").trim());
      text = "";
    } else if (char === "}") {
      const selector = open.pop();
      const narrow = open.some((query) => /^@(media|container)\b.*(max-width|width\s*<)/.test(query));
      if (narrow && /(^|;)\s*display\s*:\s*none\b/.test(text)) found.push(selector);
      text = "";
    } else text += char;
  }
  return found;
}

test("nothing in the signed-in app is hidden on a phone without another way to reach it", () => {
  const files = readdirSync(src, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(".css") && !PUBLIC_SITE.test(file))
    .sort();
  const hidden = files.flatMap((file) =>
    hiddenWhenNarrow(readFileSync(new URL(file, src), "utf8")).map((selector) => `${file}: ${selector}`)
  );
  const explained = Object.entries(STILL_REACHABLE).flatMap(([file, rules]) =>
    Object.keys(rules).map((selector) => `${file}: ${selector}`)
  );
  assert.deepEqual(
    hidden.filter((rule) => !explained.includes(rule)),
    [],
    "hidden on narrow screens with no stated way to reach it: stack it under the row instead of display: none"
  );
  assert.deepEqual(
    explained.filter((rule) => !hidden.includes(rule)),
    [],
    "these rules are gone, so drop them from the list"
  );
});
