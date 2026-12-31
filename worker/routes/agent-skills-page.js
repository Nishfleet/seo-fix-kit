import { escapeHtml } from "../../shared/html.js";
import { AGENT_SKILLS, AGENT_SKILL_GROUPS } from "../../shared/agent-skills.js";
import { publicProductPageHtml } from "./pages.js";

const REPO = "Nishfleet/seo-fix-kit";

const STYLE = `
      .skill-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); list-style: none; margin: 0; padding: 0; }
      .skill-grid > li { background: transparent; border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 8px; grid-template-rows: auto 1fr auto auto; padding: 20px; }
      .skill-grid h3 { margin: 0; }
      .skill-grid p { margin: 0; }
      .skill-ask { color: var(--ink); font-style: italic; }
      .skill-grid code { font-size: 13px; overflow-wrap: anywhere; }
      .install-steps { display: grid; gap: 24px; margin-bottom: 24px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
      .install-steps > div { display: grid; grid-template-rows: auto 1fr auto; }
      .install-steps pre.code-block { margin: 12px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
      .install-steps h3 { margin: 0 0 4px; }
      .install-steps p { margin: 0; }`;

const command = (/** @type {string} */ text, /** @type {string} */ name, /** @type {boolean} */ newLook) => {
  const code = newLook ? text.replaceAll(REPO, `<span class="keep-whole">${REPO}</span>`) : text;
  const block = `<pre class="code-block"><code>${code}</code></pre>`;
  return newLook
    ? `<div class="code-wrap">${block}<button type="button" class="code-copy" aria-label="Copy ${name}">Copy</button></div>`
    : block;
};

export function agentSkillsHtml(/** @type {string} */ origin, { newLook = false } = {}) {
  const groups = AGENT_SKILL_GROUPS.map(
    (group) => `
      <section class="band" id="${group.title.toLowerCase().replace(/[^a-z]+/g, "-")}">
        <h2>${escapeHtml(group.title)}</h2>
        <ul class="skill-grid">${group.skills
          .map(
            (skill) => `
          <li id="${skill.name}">
            <h3>${escapeHtml(skill.title)}</h3>
            <p>${escapeHtml(skill.line)}</p>
            <p class="skill-ask">“${escapeHtml(skill.ask)}”</p>
            <p${newLook ? ' class="skill-foot"' : ""}><code>${skill.name}</code>${newLook ? "" : " · "}<a href="${origin}/.well-known/agent-skills/${skill.name}/SKILL.md">Read the skill</a></p>
          </li>`
          )
          .join("")}
        </ul>
      </section>`
  ).join("");
  return publicProductPageHtml({
    origin,
    path: "/agent-skills",
    title: "SEO agent skills for Claude Code, Cursor and Codex",
    description: `${AGENT_SKILLS.length} free skills teach Claude Code, Cursor, Codex and other agents to audit and fix SEO. They also read Search Console, track AI answers and run weekly check-ins.`,
    eyebrow: "Agent skills",
    heading: "Give your coding agent an SEO playbook.",
    lead: `${AGENT_SKILLS.length} free skills tell Claude Code, Cursor, Codex and other agents how to audit a site, fix what they find and keep watch, using SEO Fix Kit's MCP server. Install them in one line, then ask in plain words.`,
    extraStyle: STYLE,
    body: `
      <section class="band" id="install">
        <h2>Install</h2>
        <div class="install-steps">
          <div>
            <h3>Any agent</h3>
            <p>Installs all ${AGENT_SKILLS.length} skills.</p>
            ${command("npx skills add seofixkit.com", "the install command", newLook)}
            <p>Or from GitHub: <code>npx skills add ${newLook ? `<span class="keep-whole">${REPO}</span>` : REPO}</code></p>
          </div>
          <div>
            <h3>Claude Code plugin</h3>
            <p>Skills and the MCP server in one step.</p>
            ${command(`/plugin marketplace add ${REPO}\n/plugin install seofixkit@seofixkit`, "the plugin commands", newLook)}
          </div>
          <div>
            <h3>Connect the MCP server</h3>
            <p>The skills call it. Sign in once in the browser; no API key.</p>
            ${command(`claude mcp add --transport http seofixkit ${origin}/mcp`, "the connect command", newLook)}
          </div>
        </div>
        <p>Claude.ai, ChatGPT, Cursor, Codex and Windsurf setup is in the <a href="${origin}/docs/mcp">MCP guide</a>. The skills are free and MIT licensed. Connecting is free too: without a paid plan, audits and Search Console tools return a preview of each result. Ready-made prompts are in the <a href="${origin}/ai-prompts">prompt library</a>, and the skills index is at <a href="${origin}/.well-known/agent-skills/index.json">/.well-known/agent-skills/index.json</a>.</p>
      </section>${groups}`
  });
}
