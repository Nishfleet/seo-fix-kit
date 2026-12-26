import { isPrivateHostname } from "./url-safety.js";

export const GITLAB_DEFAULT_SITE = "gitlab.com";
export const GITLAB_TREE_PAGES = 30;

export function cleanGitLabSite(input = "") {
  const host = String(input || GITLAB_DEFAULT_SITE)
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.$/, "")
    .toLowerCase();
  if (!host) return { site: GITLAB_DEFAULT_SITE };
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host))
    return { error: "Enter your GitLab address, like gitlab.com or gitlab.example.com." };
  if (isPrivateHostname(host) || /^\d+(\.\d+){3}$/.test(host))
    return { error: "Use a public GitLab address. Private or internal addresses can’t be reached." };
  return { site: host };
}

export function cleanGitLabProject(input = "") {
  const value = String(input || "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "")
    .replace(/\/-\/.*$/, "");
  if (/^\d+$/.test(value) || /^[\w.-]+(\/[\w.-]+)+$/.test(value)) return { project: value };
  return { error: "Enter the GitLab project as group/project or its project ID." };
}

/** @param {string | number} project */
export const gitlabProjectPath = (project) => encodeURIComponent(String(project));
/** @param {string} site @param {string} path */
export const gitlabApi = (site, path) => `https://${site}/api/v4${path}`;
/** @param {string} token @param {boolean} [json] @returns {Record<string, string>} */
export const gitlabHeaders = (token, json = false) => ({
  authorization: `Bearer ${token}`,
  accept: "application/json",
  "user-agent": "SEO-Fix-Kit",
  ...(json ? { "content-type": "application/json" } : {})
});

/** @param {{ site?: string | null, project: string | number, token: string }} config @param {string} title @param {string} description @param {string} [severity] */
export function gitlabIssueRequest(config, title, description, severity = "") {
  return {
    url: gitlabApi(config.site || GITLAB_DEFAULT_SITE, `/projects/${gitlabProjectPath(config.project)}/issues`),
    init: {
      method: "POST",
      headers: gitlabHeaders(config.token, true),
      body: JSON.stringify({
        title,
        description,
        labels: ["seo", severity === "critical" ? "priority::high" : ""].filter(Boolean).join(",")
      })
    }
  };
}

/** @param {Array<{ path: string, content: string, mode?: string }>} files @param {Set<string> | Iterable<string> | null | undefined} existingPaths */
export function gitlabCommitActions(files, existingPaths) {
  const existing = existingPaths instanceof Set ? existingPaths : new Set(existingPaths || []);
  return files.map((file) => ({
    action: existing.has(file.path) ? "update" : "create",
    file_path: file.path,
    content: file.content,
    ...(file.mode === "100755" ? { execute_filemode: true } : {})
  }));
}

/** @param {{ title: string, body: string }} plan @param {string} branch @param {string} targetBranch */
export function gitlabMergeRequestBody(plan, branch, targetBranch) {
  return {
    source_branch: branch,
    target_branch: targetBranch,
    title: plan.title,
    description: plan.body.replace(/\bpull request\b/gi, "merge request"),
    remove_source_branch: true
  };
}
