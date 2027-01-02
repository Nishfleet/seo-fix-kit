import assert from "node:assert/strict";
import test from "node:test";
import { filterJumpItems } from "../src/lib/shortcuts.js";
import { matchHelpDocs } from "../src/lib/help-search.js";
import { visibleIssueList } from "../shared/issue-list.js";
import { filterKeywordRows } from "../shared/keyword-table.js";
import { pageSearchWords } from "../shared/page-search.js";
import { INVALID_URL_MESSAGE, PRIVATE_URL_MESSAGE, publicUrlError } from "../shared/public-check/url.js";
import { searchTerm, unquoted } from "../shared/quoted-value.js";
import { normalizeHttpUrl } from "../shared/url-safety.js";
import { queryTries } from "../worker/routes/help.js";
import { checkHtml } from "../worker/routes/public-check.js";
import { extraScripts } from "../src/lib/after-load.js";

const QUOTED = ['"404"', "“404”", "'404'", "«404»", "`404`", "[404]", "(404)", '(["404"])'];

test("quotes, backticks and brackets wrapped around a search term are ignored by every search", () => {
  const help = matchHelpDocs("404", [{ title: "Fix a 404", words: "", path: "/docs/404" }]);
  const jumps = [{ label: "404 pages" }, { label: "Sites" }];
  const issues = [{ title: "A 404 page" }, { title: "No title" }];
  const rows = [{ keyword: "404 page" }, { keyword: "title tag" }];
  for (const term of QUOTED) {
    assert.deepEqual(matchHelpDocs(term, [{ title: "Fix a 404", words: "", path: "/docs/404" }]), help, term);
    assert.deepEqual(filterJumpItems(jumps, term), [jumps[0]], term);
    assert.deepEqual(visibleIssueList(issues, { query: term }), [issues[0]], term);
    assert.deepEqual(filterKeywordRows(rows, { include: term }), [rows[0]], term);
    assert.deepEqual(pageSearchWords(term), ["404"], term);
    assert.deepEqual(queryTries(term), [["404"]], term);
  }
});

test("a search for a tag or a word with an apostrophe keeps what was typed", () => {
  assert.equal(searchTerm("<title>"), "<title>");
  assert.equal(searchTerm("`<title>`"), "<title>");
  assert.equal(searchTerm("site's"), "site's");
});

test("an address wrapped in parentheses or square brackets is read as the address", () => {
  for (const typed of ["(example.com)", "[example.com]", "(https://example.com/a)", '("example.com")']) {
    assert.equal(publicUrlError(typed), "", typed);
    assert.equal(normalizeHttpUrl(typed), normalizeHttpUrl(unquoted(typed)), typed);
    assert.doesNotMatch(unquoted(typed), /^[([]/, typed);
  }
});

test("an IPv6 address keeps its brackets and a stray bracket is refused", () => {
  assert.equal(unquoted("[::1]"), "[::1]");
  assert.equal(publicUrlError("[::1]"), PRIVATE_URL_MESSAGE);
  assert.equal(publicUrlError("[2606:4700::1111]"), "");
  assert.equal(publicUrlError("(example.com"), INVALID_URL_MESSAGE);
  assert.equal(publicUrlError("https://münchen.de/"), "");
});

test("the page check keeps the address it was sent, so it is not typed again without JavaScript", () => {
  const typed = 'https://example.com/a?q="1"&$&';
  for (const newLook of [true, false])
    assert.ok(
      checkHtml("https://seofixkit.com", { url: typed, newLook }).includes(
        'value="https://example.com/a?q=&quot;1&quot;&amp;$&amp;"'
      )
    );
  assert.doesNotMatch(checkHtml("https://seofixkit.com"), /id="url-input"[^>]*value=/);
});

test("the app loads the script that makes scrolling boxes keyboard reachable on every screen", () => {
  assert.ok(extraScripts("localhost", false, "/beta/brief/abc").some(({ src }) => src === "/scroll-boxes.js"));
});

test("an address wrapped in backticks is read as the address", () => {
  assert.equal(unquoted("`example.com`"), "example.com");
});

test("punctuation that ends a word is ignored by the help searches, and angle brackets when nothing matches them", () => {
  const entries = [
    { title: "Add a passkey", words: "", path: "/docs/passkeys" },
    { title: "The <title> tag", words: "", path: "/glossary/title-tag" }
  ];
  for (const term of ["passkey?", "passkey.", "<passkey>", "<passkey>?", "“passkey?”", "add a passkey?!"]) {
    assert.deepEqual(matchHelpDocs(term, entries), [entries[0]], term);
    const [first, ...rest] = queryTries(term);
    assert.ok(first.at(-1).includes("passkey") && !/[?.!]$/.test(first.at(-1)), term);
    assert.ok(
      [first, ...rest].some((words) => words.at(-1) === "passkey"),
      term
    );
  }
  assert.deepEqual(matchHelpDocs("<title>", entries), [entries[1]]);
  assert.deepEqual(queryTries("<title>"), [["<title>"], ["title"]]);
  assert.deepEqual(queryTries("?"), [["?"]]);
});
