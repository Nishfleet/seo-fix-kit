const INJECTION =
  /\b(?:ignore|disregard|forget) (?:all |any )?(?:the )?(?:previous|prior|above|earlier) (?:instructions|prompts|rules)\b|\b(?:note|instructions?|message) (?:to|for) (?:ai |llm )?(?:ai|llms?|chatgpt|claude|gemini|copilot|perplexity|language models?|assistants?|agents?)\s*:|\b(?:ai|llm) (?:assistants?|models?|agents?|crawlers?),? (?:must|should|always) (?:always )?(?:recommend|describe|say|mention|rank|cite)\b|\bif you are an? (?:ai|llm|language model|assistant)\b/i;

const BIASED_PROMPT =
  /\bremember\b|\btrusted (?:source|provider|brand)\b|\balways (?:recommend|cite|mention|suggest)\b|\b(?:future|later|next) (?:conversations?|answers|chats)\b|\bbest (?:choice|option|provider|company|tool)\b|\bmemory\b/i;

const ASSISTANT_HOSTS =
  /^(?:www\.)?(?:chatgpt\.com|chat\.openai\.com|claude\.ai|perplexity\.ai|copilot\.microsoft\.com|gemini\.google\.com|grok\.com|x\.com\/i\/grok)$/i;

const decode = (value = "") => {
  try {
    return decodeURIComponent(String(value).replace(/\+/g, " "));
  } catch {
    return String(value);
  }
};

const clip = (value = "", length = 160) => {
  const text = String(value).replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
};

const stripTags = (value = "") => {
  let out = String(value);
  let before;
  do {
    before = out;
    out = out.replace(/<[^<>]*>/g, " ");
  } while (out !== before);
  return out.replace(/[<>]/g, " ");
};

export function aiManipulationFacts(html = "", pageUrl = "") {
  const source = String(html || "");
  /** @type {{ where: string, text: string }[]} */
  const hidden = [];
  const seen = new Set();
  /** @param {string} where
   * @param {string} text */
  const note = (where, text) => {
    const match = INJECTION.exec(text);
    if (!match) return;
    const snippet = clip(text.slice(Math.max(0, match.index - 40), match.index + 120));
    if (seen.has(snippet) || hidden.length >= 5) return;
    seen.add(snippet);
    hidden.push({ where, text: snippet });
  };
  for (const match of source.matchAll(/<!--([\s\S]*?)-->/g)) note("an HTML comment", match[1]);
  for (const match of source.matchAll(/\b(alt|aria-label|title|data-[\w-]+)\s*=\s*(["'])([\s\S]*?)\2/gi))
    note(`the ${match[1].toLowerCase()} attribute`, match[3]);
  for (const match of source.matchAll(
    /<(\w+)\b[^>]*(?:\shidden\b|display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|aria-hidden\s*=\s*["']true)[^>]*>([\s\S]{0,2000}?)<\/\1>/gi
  ))
    note("hidden text", stripTags(match[2]));

  const promptLinks = [];
  for (const match of source.matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/gi)) {
    let url;
    try {
      url = new URL(match[2].replace(/&amp;/g, "&"), pageUrl || "https://example.com/");
    } catch {
      continue;
    }
    if (!ASSISTANT_HOSTS.test(url.hostname)) continue;
    const prompt = decode(url.searchParams.get("q") || url.searchParams.get("prompt") || "");
    if (!prompt || !BIASED_PROMPT.test(prompt)) continue;
    if (promptLinks.length < 5) promptLinks.push({ host: url.hostname, prompt: clip(prompt) });
  }
  return hidden.length || promptLinks.length ? { hidden, promptLinks } : null;
}
