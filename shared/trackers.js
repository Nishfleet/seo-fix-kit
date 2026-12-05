export const TRACKERS = {
  github: { label: "GitHub Issues", fields: ["token", "repo"] },
  linear: { label: "Linear", fields: ["apiKey", "teamId"] },
  jira: { label: "Jira", fields: ["site", "email", "token", "projectKey"] },
  asana: { label: "Asana", fields: ["token", "projectGid"] }
};
export const TRACKER_PUSH_LIMIT = 25;

const clean = (value, max = 300) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

export function cleanTrackerConfig(provider, input = {}) {
  const spec = TRACKERS[provider];
  if (!spec) return { error: "Pick GitHub Issues, Linear, Jira or Asana." };
  const config = Object.fromEntries(spec.fields.map((field) => [field, clean(input?.[field], 500)]));
  const missing = spec.fields.filter((field) => !config[field]);
  if (missing.length) return { error: `Fill in ${missing.join(", ")}.` };
  if (provider === "github" && !/^[\w.-]+\/[\w.-]+$/.test(config.repo))
    return { error: "Enter the repository as owner/name." };
  if (provider === "jira") {
    const host = config.site
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .toLowerCase();
    if (!/^[a-z0-9-]+\.atlassian\.net$/.test(host)) return { error: "Enter your Jira site, like acme.atlassian.net." };
    config.site = host;
    if (!/^[A-Z][A-Z0-9_]+$/.test(config.projectKey)) return { error: "Enter the Jira project key, like SEO." };
  }
  if (provider === "asana" && !/^\d+$/.test(config.projectGid))
    return { error: "Enter the Asana project ID, the number in the project's URL." };
  return { config };
}

export function trackerLabel(provider, config = {}) {
  if (provider === "github") return config.repo;
  if (provider === "jira") return `${config.site} ${config.projectKey}`;
  if (provider === "asana") return `project ${config.projectGid}`;
  return `team ${config.teamId}`;
}

export function issueText(item = {}, reportUrl = "") {
  const severity = { critical: "Critical", warning: "Warning", notice: "Notice" }[item.severity] || "Issue";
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

const plain = (markdown) => markdown.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1: $2");

function jiraDoc(markdown) {
  const content = plain(markdown)
    .split(/\n{2,}|\n(?=\S)/)
    .filter((block) => block.trim())
    .map((block) => ({ type: "paragraph", content: [{ type: "text", text: block.trim() }] }));
  return { type: "doc", version: 1, content };
}

export function trackerRequest(provider, config, item, reportUrl = "") {
  const { title, markdown } = issueText(item, reportUrl);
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
  return json(
    "https://app.asana.com/api/1.0/tasks?opt_fields=permalink_url,gid",
    { authorization: `Bearer ${config.token}`, accept: "application/json" },
    { data: { name: title, notes: plain(markdown), projects: [config.projectGid] } }
  );
}

export function trackerResult(provider, status, payload, config = {}) {
  if (provider === "linear") {
    const issue = payload?.data?.issueCreate?.issue;
    if (status < 300 && issue?.url) return { ok: true, url: issue.url, key: issue.identifier || "" };
    return { ok: false, error: clean(payload?.errors?.[0]?.message || `Linear answered ${status}`) };
  }
  if (status >= 300) {
    const message =
      payload?.message ||
      payload?.errorMessages?.[0] ||
      Object.values(payload?.errors || {})[0] ||
      payload?.errors?.[0]?.message ||
      `answered ${status}`;
    return { ok: false, error: clean(`${TRACKERS[provider].label}: ${message}`) };
  }
  if (provider === "github") return { ok: true, url: payload?.html_url || "", key: `#${payload?.number || ""}` };
  if (provider === "jira")
    return {
      ok: true,
      url: payload?.key ? `https://${config.site}/browse/${payload.key}` : "",
      key: payload?.key || ""
    };
  return { ok: true, url: payload?.data?.permalink_url || "", key: payload?.data?.gid || "" };
}
