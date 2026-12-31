import { escapeHtml } from "../../shared/html.js";
import { PROMPT_LIBRARY } from "../../shared/mcp-prompts.js";
import { publicProductPageHtml } from "./pages.js";

const promptItem = (/** @type {string} */ example, /** @type {boolean} */ newLook) =>
  newLook
    ? `<li><span>${escapeHtml(example)}</span><button type="button" class="prompt-copy" aria-label="Copy: ${escapeHtml(example)}">Copy</button></li>`
    : `<li>${escapeHtml(example)}</li>`;

export function aiPromptsHtml(/** @type {string} */ origin, { newLook = false } = {}) {
  const sections = PROMPT_LIBRARY.map(
    (prompt) => `
      <section class="band${newLook ? " prompt-group" : ""}" id="${prompt.name}">
        <h2>${escapeHtml(prompt.title)}</h2>
        <p>${escapeHtml(prompt.description)} In clients that list MCP prompts, pick <code>${prompt.name}</code>.</p>
        <ul class="check-list${newLook ? " prompt-list" : ""}">${prompt.examples.map((example) => promptItem(example, newLook)).join("")}</ul>
      </section>`
  ).join("");
  return publicProductPageHtml({
    origin,
    path: "/ai-prompts",
    title: "Prompts for Claude and ChatGPT",
    description:
      "Ready-to-use prompts for SEO Fix Kit in Claude, ChatGPT and other AI assistants. Audit a site, find quick wins, use Search Console and size up competitors.",
    eyebrow: "Prompt library",
    heading: "What to ask SEO Fix Kit from Claude or ChatGPT.",
    lead: `Connect SEO Fix Kit to your assistant with the MCP server at ${origin}/mcp, sign in, then ask in plain words. These prompts work as written; swap in your own site.`,
    body: `${sections}
      <section class="band${newLook ? " prompt-connect" : ""}">
        <h2>Connect it</h2>
        <p>Claude: Settings, Connectors, add a custom connector with <code>${origin}/mcp</code>. ChatGPT: Settings, Apps, turn on developer mode and add an app with the same address. Claude Code: <code>claude mcp add --transport http seofixkit ${origin}/mcp</code>. Full setup is in the <a href="${origin}/docs#api">docs</a>. To teach your agent the whole workflow, add the free <a href="${origin}/agent-skills">agent skills</a>. Site audits and Search Console tools need a paid plan; without one you get a preview of each result.</p>
      </section>`
  });
}
