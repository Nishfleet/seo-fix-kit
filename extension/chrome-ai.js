export const SUMMARY_OPTIONS = Object.freeze({
  type: "key-points",
  format: "plain-text",
  length: "short",
  expectedInputLanguages: ["en"],
  outputLanguage: "en",
  sharedContext: "A web page, summarised the way a browser assistant would explain it to someone who hasn't opened it"
});

export const PAGE_TEXT_LIMIT = 12000;

/**
 * Whether Chrome's built-in summariser can run here, and if it first needs a download.
 * @param {any} scope the global scope, `globalThis` in the extension
 * @returns {Promise<"ready" | "download" | "none">}
 */
export async function summarizerState(scope) {
  const api = scope?.Summarizer;
  if (!api?.availability) return "none";
  const availability = await api.availability(SUMMARY_OPTIONS).catch(() => "unavailable");
  if (availability === "available") return "ready";
  if (availability === "downloadable" || availability === "downloading") return "download";
  return "none";
}

/**
 * Splits the summariser's plain-text key points into lines.
 * @param {string} output
 * @returns {string[]}
 */
export function keyPoints(output) {
  return String(output || "")
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 5);
}

/**
 * What the page itself says it is about: its meta description, or else its title and first H1.
 * @param {{ description?: string | null, title?: string, h1?: string[] }} facts
 * @returns {{ label: string, text: string }}
 */
export function intendedAnswer(facts) {
  const description = String(facts?.description || "").trim();
  if (description) return { label: "The page's own description", text: description };
  const heading = facts?.h1?.[0] || "";
  const title = String(facts?.title || "").trim();
  const text = [title, heading && heading !== title ? heading : ""].filter(Boolean).join(" · ");
  return {
    label: "The page's title and heading (it has no description)",
    text: text || "Nothing: no description, title or H1"
  };
}

/**
 * Runs Chrome's on-device summariser over the page text. Must be called from a click when a download is needed.
 * @param {any} scope
 * @param {string} pageText
 * @param {(fraction: number) => void} [onProgress]
 * @returns {Promise<string[]>}
 */
export async function summarisePage(scope, pageText, onProgress = () => {}) {
  const summarizer = await scope.Summarizer.create({
    ...SUMMARY_OPTIONS,
    monitor(monitor) {
      monitor.addEventListener("downloadprogress", (event) => onProgress(event.loaded));
    }
  });
  try {
    return keyPoints(await summarizer.summarize(String(pageText || "").slice(0, PAGE_TEXT_LIMIT)));
  } finally {
    summarizer.destroy?.();
  }
}
