import { searchTries } from "../../shared/quoted-value.js";
import { finder } from "../../shared/find-match.js";

/** @typedef {{ title: string, path: string, words: string, group?: string }} HelpEntry */

export const POPULAR = [
  { title: "Run your first audit", path: "/docs/first-audit", words: "start begin new scan crawl check" },
  { title: "Read a report", path: "/docs/read-report", words: "score problems findings severity evidence" },
  { title: "Download the fix files", path: "/docs/fix-files", words: "fix pack download zip code developer prompt" },
  {
    title: "Share a report, download a PDF or export CSV",
    path: "/docs/share-report",
    words: "share link pdf csv export"
  }
];
const SHOWN = 6;
const holds = finder();

/** @type {Promise<HelpEntry[] | null> | null} */
let helpIndex = null;

/** @returns {Promise<HelpEntry[] | null>} the docs, issue and glossary pages to search, fetched once when Help first
 *   opens, or null when the index couldn't be loaded (the next call fetches it again)
 */
export function loadHelpIndex() {
  helpIndex ??= fetch("/help-index.json", { credentials: "same-origin" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
    .then((entries) => (Array.isArray(entries) ? entries : []))
    .catch(() => {
      helpIndex = null;
      return null;
    });
  return helpIndex;
}

/** @param {string} path
 * @returns {"Issue" | "Glossary" | "Docs"} the kind of help page a path leads to, shown beside each search result
 */
export function helpKind(path) {
  if (path === "/issues" || path.startsWith("/issues/")) return "Issue";
  if (path === "/glossary" || path.startsWith("/glossary/")) return "Glossary";
  return "Docs";
}

/** @param {string} text */
const folded = (text) =>
  text
    .toLowerCase()
    .replace(/[‘’‚‛ʼ′]/g, "'")
    .replace(/[“”„‟″«»]/g, '"');

/** @param {string} query
 * @param {HelpEntry[]} entries
 * @returns {{ docs: HelpEntry[], near: boolean }} the best matches: every word must appear, and a title that starts
 * with the query, then one that holds every word, ranks first. When no entry holds every word, `near` is true and the
 * entries holding the most of them are listed.
 */
export function searchHelpDocs(query, entries) {
  const tries = searchTries(query).map(folded);
  if (!tries[0]) return { docs: POPULAR, near: false };
  for (const phrase of tries) {
    const found = matching(phrase, entries);
    if (found.length) return { docs: found, near: false };
  }
  const docs = holds
    .closest(
      entries.map((entry) => {
        const name = folded(`${entry.title} , ${entry.words}`);
        return { title: folded(entry.title), name, text: name };
      }),
      tries[0],
      SHOWN
    )
    .map((at) => entries[at]);
  return { docs, near: docs.length > 0 };
}

/** @param {string} query
 * @param {HelpEntry[]} entries */
export const matchHelpDocs = (query, entries) => searchHelpDocs(query, entries).docs;

/** @param {string} phrase
 * @param {HelpEntry[]} entries */
function matching(phrase, entries) {
  const rank = (entry) => {
    const title = folded(entry.title);
    if (title.startsWith(phrase)) return 0;
    return holds(title, phrase) ? 1 : 2;
  };
  const hits = holds.pick(
    entries.map((entry) => ({
      title: folded(entry.title),
      name: folded(`${entry.title} , ${entry.words}`),
      text: folded(`${entry.title} , ${entry.words} , ${entry.path}`),
      group: folded(entry.group || "")
    })),
    phrase
  );
  return entries
    .map((entry, index) => ({ entry, index, score: hits[index] }))
    .filter((item) => item.score)
    .map((item) => ({ ...item, rank: rank(item.entry) }))
    .sort((a, b) => a.rank - b.rank || b.score - a.score || a.index - b.index)
    .slice(0, SHOWN)
    .map((item) => item.entry);
}
