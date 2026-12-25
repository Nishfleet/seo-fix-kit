/** @type {Array<[string, RegExp]>} */
export const AI_ASSISTANT_SOURCES = [
  ["ChatGPT", /(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$/],
  ["Perplexity", /(^|\.)perplexity\.ai$/],
  ["Gemini", /(^|\.)gemini\.google\.com$|^bard\.google\.com$/],
  ["Copilot", /(^|\.)copilot\.microsoft\.com$|^copilot\.cloud\.microsoft$/],
  ["Claude", /(^|\.)claude\.ai$/],
  ["DeepSeek", /(^|\.)chat\.deepseek\.com$/],
  ["Grok", /(^|\.)grok\.com$/],
  ["Meta AI", /(^|\.)meta\.ai$/],
  ["You.com", /(^|\.)you\.com$/]
];

const NAMES = new Map(AI_ASSISTANT_SOURCES.map(([name]) => [name.toLowerCase(), name]));

/** @param {unknown} [value] @returns {string} */
export function aiAssistantOf(value = "") {
  const text = String(value || "")
    .trim()
    .toLowerCase();
  if (!text) return "";
  const named = NAMES.get(text);
  if (named) return named;
  const host = text
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/:?#].*$/, "")
    .replace(/^www\./, "");
  return AI_ASSISTANT_SOURCES.find(([, pattern]) => pattern.test(host))?.[0] || "";
}
