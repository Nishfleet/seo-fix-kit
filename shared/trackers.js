import { escapeHtml } from "./html.js";
import { GITLAB_DEFAULT_SITE, cleanGitLabProject, cleanGitLabSite, gitlabIssueRequest } from "./gitlab.js";

/** @typedef {{ label: string, fields: string[], optional?: string[] }} TrackerSpec */
/** @typedef {Record<string, string>} TrackerConfig */
/** @typedef {{ severity?: string, title?: string, pageLabel?: string, pageUrl?: string, proof?: string, fix?: string, snippet?: string, acceptance?: string }} TrackerItem */
/** @typedef {{ url: string, init: { method: string, headers: Record<string, string>, body: string } }} TrackerFetch */
/** @typedef {{
 *   data?: { issueCreate?: { issue?: { url?: string, identifier?: string } }, create_item?: { id?: string | number, url?: string }, permalink_url?: string, gid?: string },
 *   errors?: { [key: string]: unknown, 0?: { message?: unknown } },
 *   errorMessages?: unknown[], message?: unknown, err?: unknown, error_message?: unknown, error_description?: unknown,
 *   html_url?: string, number?: number, web_url?: string, iid?: number, key?: string, url?: string, shortUrl?: string,
 *   idShort?: number, custom_id?: string, id?: string
 * }} TrackerPayload */

/** @type {Record<string, TrackerSpec>} */
export const TRACKERS = {
  github: { label: "GitHub Issues", fields: ["token", "repo"] },
  linear: { label: "Linear", fields: ["apiKey", "teamId"] },
  jira: { label: "Jira", fields: ["site", "email", "token", "projectKey"] },
  asana: { label: "Asana", fields: ["token", "projectGid"] },
  clickup: { label: "ClickUp", fields: ["token", "listId"] },
  trello: { label: "Trello", fields: ["key", "token", "listId"] },
  monday: { label: "monday.com", fields: ["token", "boardId", "groupId"], optional: ["groupId"] },
  notion: { label: "Notion", fields: ["token", "databaseId", "titleProperty"], optional: ["titleProperty"] },
  hubspot: { label: "HubSpot", fields: ["token", "portalId", "ownerId"], optional: ["ownerId"] },
  gitlab: { label: "GitLab", fields: ["site", "token", "project"], optional: ["site"] }
};
export const TRACKER_NAMES =
  "GitHub Issues, GitLab, Linear, Jira, Asana, ClickUp, Trello, monday.com, Notion or HubSpot";
export const HUBSPOT_TASK_DUE_DAYS = 7;
export const MONDAY_API_VERSION = "2025-10";
export const NOTION_API_VERSION = "2022-06-28";
export const TRACKER_PUSH_LIMIT = 25;

/** @type {Record<string, string>} */
const SEVERITY_LABELS = { critical: "Critical", warning: "Warning", notice: "Notice" };

/** @param {unknown} value @param {number} [max] */
const clean = (value, max = 300) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

/** @param {string} provider @param {Record<string, unknown> | null} [input]
 * @returns {{ error: string, field?: string, config?: undefined } | { config: TrackerConfig, error?: undefined, field?: undefined }} */
export function cleanTrackerConfig(provider, input = {}) {
  const spec = TRACKERS[provider];
  if (!spec) return { error: `Pick ${TRACKER_NAMES}.` };
  /** @type {TrackerConfig} */
  const config = Object.fromEntries(spec.fields.map((field) => [field, clean(input?.[field], 500)]));
  if (provider === "gitlab") {
    const site = cleanGitLabSite(config.site || GITLAB_DEFAULT_SITE);
    if (site.error) return { error: site.error, field: "site" };
    const project = cleanGitLabProject(config.project);
    if (project.error) return { error: project.error, field: "project" };
    if (!config.token) return { error: "Fill in token.", field: "token" };
    /** @description cleanGitLabSite and cleanGitLabProject give either a non-empty error or the cleaned value, so past the checks above the value is there */
    const cleaned = { site: /** @type {string} */ (site.site), project: /** @type {string} */ (project.project) };
    return { config: { site: cleaned.site, token: config.token, project: cleaned.project } };
  }
  const missing = spec.fields.filter((field) => !config[field] && !spec.optional?.includes(field));
  if (missing.length) return { error: `Fill in ${missing.join(", ")}.`, field: missing[0] };
  if (provider === "github" && !/^[\w.-]+\/[\w.-]+$/.test(config.repo))
    return { error: "Enter the repository as owner/name.", field: "repo" };
  if (provider === "jira") {
    const host = config.site
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .toLowerCase();
    if (!/^[a-z0-9-]+\.atlassian\.net$/.test(host))
      return { error: "Enter your Jira site, like acme.atlassian.net.", field: "site" };
    config.site = host;
    if (!/^[A-Z][A-Z0-9_]+$/.test(config.projectKey))
      return { error: "Enter the Jira project key, like SEO.", field: "projectKey" };
  }
  if (provider === "asana" && !/^\d+$/.test(config.projectGid))
    return { error: "Enter the Asana project ID, the number in the project's URL.", field: "projectGid" };
  if (provider === "clickup" && !/^\d+$/.test(config.listId))
    return { error: "Enter the ClickUp list ID, the number after /li/ in the list's URL.", field: "listId" };
  if (provider === "trello") {
    if (!/^[a-f0-9]{32}$/i.test(config.key))
      return { error: "Enter your Trello API key, 32 letters and numbers.", field: "key" };
    if (!/^[\w-]{32,}$/.test(config.token))
      return { error: "Enter the Trello token you generated for that key.", field: "token" };
    if (!/^[a-f0-9]{24}$/i.test(config.listId))
      return {
        error: "Enter the Trello list ID, 24 letters and numbers. Add .json to a card's URL to find idList.",
        field: "listId"
      };
  }
  if (provider === "monday") {
    if (!/^\d+$/.test(config.boardId))
      return { error: "Enter the monday.com board ID, the number in the board's URL.", field: "boardId" };
    if (config.groupId && !/^[\w-]{1,100}$/.test(config.groupId))
      return {
        error: "Enter the group ID as it appears in monday.com, like topics, or leave it blank.",
        field: "groupId"
      };
  }
  if (provider === "notion") {
    const id = (config.databaseId.match(/[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i)?.[0] || "")
      .replace(/-/g, "")
      .toLowerCase();
    if (!id) return { error: "Enter the Notion database link or its 32-character ID.", field: "databaseId" };
    config.databaseId = id;
    config.titleProperty = config.titleProperty.slice(0, 100) || "Name";
  }
  if (provider === "hubspot") {
    if (!/^pat-[a-z0-9]+-[\w-]{8,}$/i.test(config.token))
      return { error: "Enter the HubSpot private app token. It starts with pat-.", field: "token" };
    if (!/^\d{1,12}$/.test(config.portalId))
      return {
        error: "Enter your HubSpot account ID, the number in the top right of HubSpot or in its URLs.",
        field: "portalId"
      };
    if (config.ownerId && !/^\d{1,12}$/.test(config.ownerId))
      return { error: "Enter the owner ID as a number, or leave it blank.", field: "ownerId" };
  }
  return { config };
}

/** @param {string} provider @param {TrackerConfig} [config] @returns {string} */
export function trackerLabel(provider, config = {}) {
  if (provider === "github") return config.repo;
  if (provider === "gitlab")
    return config.site === GITLAB_DEFAULT_SITE ? config.project : `${config.site}/${config.project}`;
  if (provider === "jira") return `${config.site} ${config.projectKey}`;
  if (provider === "asana") return `project ${config.projectGid}`;
  if (provider === "clickup" || provider === "trello") return `list ${config.listId}`;
  if (provider === "monday") return `board ${config.boardId}${config.groupId ? ` ${config.groupId}` : ""}`;
  if (provider === "notion") return `database ${config.databaseId.slice(0, 8)}`;
  if (provider === "hubspot") return `account ${config.portalId}${config.ownerId ? ` owner ${config.ownerId}` : ""}`;
  return `team ${config.teamId}`;
}

/** @param {TrackerItem} [item] @param {string} [reportUrl] */
export function issueText(item = {}, reportUrl = "") {
  const severity = SEVERITY_LABELS[item.severity || ""] || "Issue";
  const title = clean(`[SEO] ${item.title || "SEO problem"}${item.pageLabel ? ` on ${item.pageLabel}` : ""}`, 240);
  const lines = [
    `**${severity}** found by SEO Fix Kit${item.pageUrl ? ` on ${item.pageUrl}` : ""}.`,
    item.proof && `\n**What we saw**\n${item.proof}`,
    item.fix && `\n**How to fix it**\n${item.fix}`,
    item.snippet && `\n**Code**\n\`\`\`\n${item.snippet.slice(0, 4000)}\n\`\`\``,
    item.acceptance && `\n**Done when**\n${item.acceptance}`,
    reportUrl && `\n[Open the report](${reportUrl})`
  ].filter(Boolean);
  return { title, markdown: lines.join("\n").slice(0, 20000) };
}

/** @param {string} markdown */
const plain = (markdown) => markdown.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1: $2");

/** @param {string} markdown */
function jiraDoc(markdown) {
  const content = plain(markdown)
    .split(/\n{2,}|\n(?=\S)/)
    .filter((block) => block.trim())
    .map((block) => ({ type: "paragraph", content: [{ type: "text", text: block.trim() }] }));
  return { type: "doc", version: 1, content };
}

const NOTION_TEXT = 2000;
const NOTION_BLOCKS = 100;

/** @param {string} text @param {string} [link] */
function notionText(text, link) {
  /** @type {{ type: string, text: { content: string, link?: { url: string } } }[]} */
  const parts = [];
  for (let at = 0; at < text.length && parts.length < 100; at += NOTION_TEXT)
    parts.push({
      type: "text",
      text: { content: text.slice(at, at + NOTION_TEXT), ...(link ? { link: { url: link } } : {}) }
    });
  return parts;
}

/** @param {string} markdown */
export function notionBlocks(markdown) {
  /** @type {Record<string, unknown>[]} */
  const blocks = [];
  /** @param {string} type @param {Record<string, unknown>} body */
  const add = (type, body) => blocks.push({ object: "block", type, [type]: body });
  const chunks = markdown.split(/```/);
  chunks.forEach((chunk, index) => {
    if (index % 2) {
      add("code", { language: "html", rich_text: notionText(chunk.replace(/^\n|\n$/g, "")) });
      return;
    }
    for (const line of chunk.split("\n").map((value) => value.trim())) {
      if (!line) continue;
      const heading = line.match(/^\*\*([^*]+)\*\*$/);
      const link = line.match(/^\[([^\]]+)\]\((https:[^)]+)\)$/);
      if (heading) add("heading_3", { rich_text: notionText(heading[1]) });
      else if (link) add("paragraph", { rich_text: notionText(link[1], link[2]) });
      else add("paragraph", { rich_text: notionText(plain(line)) });
    }
  });
  return blocks.slice(0, NOTION_BLOCKS);
}

/** @param {string} text */

/** @param {string} markdown */
export function hubspotTaskHtml(markdown) {
  const chunks = markdown.split(/```/);
  return chunks
    .map((chunk, index) =>
      index % 2
        ? `<pre>${escapeHtml(chunk.replace(/^\n|\n$/g, ""))}</pre>`
        : chunk
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              const heading = line.match(/^\*\*([^*]+)\*\*$/);
              const link = line.match(/^\[([^\]]+)\]\((https:[^)\s"<>]+)\)$/);
              if (heading) return `<p><strong>${escapeHtml(heading[1])}</strong></p>`;
              if (link) return `<p><a href="${escapeHtml(link[2])}">${escapeHtml(link[1])}</a></p>`;
              return `<p>${escapeHtml(plain(line))}</p>`;
            })
            .join("")
    )
    .join("")
    .slice(0, 65000);
}

/** @param {string} provider @param {TrackerConfig} config @param {TrackerItem} item @param {string} [reportUrl] @param {number} [now]
 * @returns {TrackerFetch} */
export function trackerRequest(provider, config, item, reportUrl = "", now = Date.now()) {
  const { title, markdown } = issueText(item, reportUrl);
  /** @param {string} url @param {Record<string, string>} headers @param {unknown} body @returns {TrackerFetch} */
  const json = (url, headers, body) => ({
    url,
    init: { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }
  });
  if (provider === "github")
    return json(
      `https://api.github.com/repos/${config.repo}/issues`,
      {
        authorization: `Bearer ${config.token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "SEO-Fix-Kit"
      },
      { title, body: markdown, labels: ["seo"] }
    );
  if (provider === "gitlab") {
    const gitlab =
      /** @type {{ site?: string, project: string, token: string }} @description cleanTrackerConfig keeps a GitLab config only with its token and project */ (
        config
      );
    return gitlabIssueRequest(gitlab, title, markdown, item.severity);
  }
  if (provider === "linear")
    return json(
      "https://api.linear.app/graphql",
      { authorization: config.apiKey },
      {
        query:
          "mutation IssueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }",
        variables: {
          input: {
            teamId: config.teamId,
            title,
            description: markdown,
            priority: item.severity === "critical" ? 2 : item.severity === "warning" ? 3 : 4
          }
        }
      }
    );
  if (provider === "jira")
    return json(
      `https://${config.site}/rest/api/3/issue`,
      { authorization: `Basic ${btoa(`${config.email}:${config.token}`)}`, accept: "application/json" },
      {
        fields: {
          project: { key: config.projectKey },
          summary: title,
          issuetype: { name: "Task" },
          labels: ["seo"],
          description: jiraDoc(markdown)
        }
      }
    );
  if (provider === "clickup")
    return json(
      `https://api.clickup.com/api/v2/list/${encodeURIComponent(config.listId)}/task`,
      { authorization: config.token, accept: "application/json" },
      {
        name: title,
        markdown_content: markdown,
        tags: ["seo"],
        priority: item.severity === "critical" ? 2 : item.severity === "warning" ? 3 : 4
      }
    );
  if (provider === "trello")
    return json(
      "https://api.trello.com/1/cards",
      {
        authorization: `OAuth oauth_consumer_key="${config.key}", oauth_token="${config.token}"`,
        accept: "application/json"
      },
      { idList: config.listId, name: title, desc: markdown.slice(0, 16000), pos: "top" }
    );
  if (provider === "monday")
    return json(
      "https://api.monday.com/v2",
      { authorization: config.token, "api-version": MONDAY_API_VERSION },
      {
        query:
          "mutation CreateItem($board: ID!, $group: String, $name: String!) { create_item(board_id: $board, group_id: $group, item_name: $name) { id url } }",
        variables: { board: config.boardId, group: config.groupId || null, name: title }
      }
    );
  if (provider === "notion")
    return json(
      "https://api.notion.com/v1/pages",
      { authorization: `Bearer ${config.token}`, "notion-version": NOTION_API_VERSION },
      {
        parent: { database_id: config.databaseId },
        properties: { [config.titleProperty || "Name"]: { title: [{ type: "text", text: { content: title } }] } },
        children: notionBlocks(markdown)
      }
    );
  if (provider === "hubspot")
    return json(
      "https://api.hubapi.com/crm/v3/objects/tasks",
      { authorization: `Bearer ${config.token}`, accept: "application/json" },
      {
        properties: {
          hs_timestamp: new Date(now + HUBSPOT_TASK_DUE_DAYS * 86400000).toISOString(),
          hs_task_subject: title,
          hs_task_body: hubspotTaskHtml(markdown),
          hs_task_status: "NOT_STARTED",
          hs_task_type: "TODO",
          hs_task_priority: item.severity === "critical" ? "HIGH" : item.severity === "warning" ? "MEDIUM" : "LOW",
          ...(config.ownerId ? { hubspot_owner_id: config.ownerId } : {})
        }
      }
    );
  return json(
    "https://app.asana.com/api/1.0/tasks?opt_fields=permalink_url,gid",
    { authorization: `Bearer ${config.token}`, accept: "application/json" },
    { data: { name: title, notes: plain(markdown), projects: [config.projectGid] } }
  );
}

/** @param {string} provider @param {TrackerConfig} config @param {{ ok?: boolean, id?: string } | null | undefined} result @param {TrackerItem} item @param {string} [reportUrl]
 * @returns {TrackerFetch | null} */
export function trackerFollowUp(provider, config, result, item, reportUrl = "") {
  if (provider !== "monday" || !result?.id) return null;
  const body = escapeHtml(plain(issueText(item, reportUrl).markdown)).replace(/\n/g, "<br>");
  return {
    url: "https://api.monday.com/v2",
    init: {
      method: "POST",
      headers: { "content-type": "application/json", authorization: config.token, "api-version": MONDAY_API_VERSION },
      body: JSON.stringify({
        query: "mutation AddUpdate($item: ID!, $body: String!) { create_update(item_id: $item, body: $body) { id } }",
        variables: { item: String(result.id), body }
      })
    }
  };
}

/** @param {string} provider @param {number} status @param {TrackerPayload | null | undefined} payload @param {TrackerConfig} [config] */
export function trackerResult(provider, status, payload, config = {}) {
  if (provider === "linear") {
    const issue = payload?.data?.issueCreate?.issue;
    if (status < 300 && issue?.url) return { ok: true, url: issue.url, key: issue.identifier || "" };
    return { ok: false, error: clean(payload?.errors?.[0]?.message || `Linear answered ${status}`) };
  }
  if (provider === "monday") {
    const created = payload?.data?.create_item;
    if (status < 300 && created?.id)
      return { ok: true, id: String(created.id), url: created.url || "", key: String(created.id) };
    const message = payload?.errors?.[0]?.message || payload?.error_message || `answered ${status}`;
    return { ok: false, error: clean(`monday.com: ${message}`) };
  }
  if (status >= 300) {
    const message =
      (typeof payload?.message === "object" ? JSON.stringify(payload.message) : payload?.message) ||
      payload?.err ||
      payload?.error_description ||
      payload?.errorMessages?.[0] ||
      payload?.errors?.[0]?.message ||
      Object.values(payload?.errors || {})[0] ||
      `answered ${status}`;
    return { ok: false, error: clean(`${TRACKERS[provider].label}: ${message}`) };
  }
  if (provider === "github") return { ok: true, url: payload?.html_url || "", key: `#${payload?.number || ""}` };
  if (provider === "gitlab") return { ok: true, url: payload?.web_url || "", key: `#${payload?.iid || ""}` };
  if (provider === "jira")
    return {
      ok: true,
      url: payload?.key ? `https://${config.site}/browse/${payload.key}` : "",
      key: payload?.key || ""
    };
  if (provider === "clickup")
    return { ok: true, url: payload?.url || "", key: payload?.custom_id || payload?.id || "" };
  if (provider === "trello")
    return {
      ok: true,
      url: payload?.shortUrl || payload?.url || "",
      key: payload?.idShort ? `#${payload.idShort}` : ""
    };
  if (provider === "notion") return { ok: true, url: payload?.url || "", key: payload?.id || "" };
  if (provider === "hubspot")
    return {
      ok: true,
      url: payload?.id ? `https://app.hubspot.com/tasks/${config.portalId}/view/all/task/${payload.id}` : "",
      key: payload?.id ? `Task ${payload.id}` : ""
    };
  return { ok: true, url: payload?.data?.permalink_url || "", key: payload?.data?.gid || "" };
}
