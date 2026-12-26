import {
  GITLAB_DEFAULT_SITE,
  GITLAB_TREE_PAGES,
  gitlabApi,
  gitlabCommitActions,
  gitlabHeaders,
  gitlabMergeRequestBody,
  gitlabProjectPath
} from "../../shared/gitlab.js";
import { isPrivateHostname, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { clearConnectionBroken, markConnectionBroken } from "./connection-alerts.js";
import { openJson, sealJson } from "./secret-box.js";
import { refreshVendorToken, vendorConfigured } from "./vendor-oauth.js";

const TIMEOUT_MS = 20_000;
const READS_AT_ONCE = 6;

export class GitLabError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "GitLabError";
    this.status = status;
  }
}

export const trackerSealContext = (ownerEmail, provider) => `tracker:${ownerEmail}:${provider}`;

export function guardedGitLabFetcher(site, options = {}) {
  const fetcher = options.fetcher || safeFetch;
  const resolver = options.privateAddressResolver || ((host) => resolvesToPrivateAddress(host, safeFetch));
  let checked = site === GITLAB_DEFAULT_SITE;
  return async (url, init = {}) => {
    const host = new URL(url).hostname;
    if (host !== site) throw new GitLabError(`Refusing to call ${host}.`);
    if (!checked) {
      if (isPrivateHostname(host) || (await resolver(host)))
        throw new GitLabError("That GitLab address points at a private or internal network.", 400);
      checked = true;
    }
    const response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal: init.signal || AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status >= 300 && response.status < 400)
      throw new GitLabError("GitLab answered with a redirect. Enter the address GitLab runs on.", response.status);
    return response;
  };
}

export const gitlabSignInRevoked = (error) =>
  [400, 401].includes(Number(error?.status)) && String(error?.code || "") === "invalid_grant";

const refreshing = new Map();

export function freshGitLabConfig(env, request, ownerEmail, config, fetcher) {
  if (!config.refreshToken || Number(config.expiresAt || 0) - 60_000 > Date.now()) return Promise.resolve(config);
  const key = `${ownerEmail}\n${config.refreshToken}`;
  if (!refreshing.has(key)) {
    refreshing.set(
      key,
      refreshGitLabConfig(env, request, ownerEmail, config, fetcher).finally(() => refreshing.delete(key))
    );
  }
  return refreshing.get(key);
}

async function refreshGitLabConfig(env, request, ownerEmail, config, fetcher) {
  if (!vendorConfigured(env, "gitlab")) throw new GitLabError("Reconnect GitLab with a personal access token.", 401);
  const redirectUri = `${new URL(request.url).origin}/api/connect/gitlab/callback`;
  let fresh;
  try {
    fresh = await refreshVendorToken(env, "gitlab", config.refreshToken, redirectUri, fetcher);
  } catch (error) {
    if (gitlabSignInRevoked(error)) {
      const saved = await loadGitLabConfig(env, ownerEmail).catch(() => null);
      if (saved?.refreshToken && saved.refreshToken !== config.refreshToken) return saved;
      await markConnectionBroken(env, ownerEmail, "gitlab", "gitlab", {
        label: config.project || "",
        reason: "Its sign-in expired or was revoked. Connect GitLab again to keep opening merge requests."
      });
      throw new GitLabError("Your GitLab sign-in expired. Connect GitLab again.", 401);
    }
    throw new GitLabError("GitLab didn’t refresh the sign-in just now. Try again in a minute.", 503);
  }
  const next = { ...config, token: fresh.accessToken, refreshToken: fresh.refreshToken, expiresAt: fresh.expiresAt };
  await env.WAITLIST_DB.prepare(
    `UPDATE tracker_connections SET config_sealed = ? WHERE owner_email = ? AND provider = 'gitlab'`
  )
    .bind(await sealJson(env, next, trackerSealContext(ownerEmail, "gitlab")), ownerEmail)
    .run();
  await clearConnectionBroken(env, ownerEmail, "gitlab", "gitlab");
  return next;
}

export async function loadGitLabConfig(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT config_sealed FROM tracker_connections WHERE owner_email = ? AND provider = 'gitlab' LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (!row) return null;
  try {
    return await openJson(env, row.config_sealed, trackerSealContext(ownerEmail, "gitlab"));
  } catch {
    throw new GitLabError("Reconnect GitLab. Its saved details can’t be read.", 401);
  }
}

export function gitlabClient(config, fetcher) {
  const site = config.site || GITLAB_DEFAULT_SITE;
  const project = `/projects/${gitlabProjectPath(config.project)}`;
  async function call(path, { method = "GET", body, raw = false } = {}) {
    const response = await fetcher(gitlabApi(site, `${project}${path}`), {
      method,
      headers: gitlabHeaders(config.token, body !== undefined),
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const message =
        typeof payload.message === "object" ? JSON.stringify(payload.message) : payload.message || payload.error;
      throw new GitLabError(
        `GitLab ${method} ${path.split("?")[0] || "/"}: ${String(message || response.status).slice(0, 200)}`,
        response.status
      );
    }
    return raw ? response.text() : response.json();
  }
  return { call };
}

export async function readGitLabRepo(client) {
  const project = await client.call("");
  if (project.archived) throw new GitLabError("This project is archived.", 409);
  const base = String(project.default_branch || "");
  if (!base) throw new GitLabError("This project is empty.", 409);
  const paths = [];
  const modes = new Map();
  let truncated = false;
  for (let page = 1; page <= GITLAB_TREE_PAGES + 1; page += 1) {
    if (page > GITLAB_TREE_PAGES) {
      truncated = true;
      break;
    }
    const batch = await client.call(
      `/repository/tree?recursive=true&per_page=100&page=${page}&ref=${encodeURIComponent(base)}`
    );
    for (const entry of batch || []) {
      if (entry.type !== "blob") continue;
      paths.push(String(entry.path));
      modes.set(String(entry.path), String(entry.mode || "100644"));
    }
    if (!batch || batch.length < 100) break;
  }
  let packageJson = null;
  if (paths.includes("package.json")) {
    try {
      packageJson = JSON.parse(
        await client.call(`/repository/files/package.json/raw?ref=${encodeURIComponent(base)}`, { raw: true })
      );
    } catch {
      packageJson = null;
    }
  }
  return {
    fullName: String(project.path_with_namespace || ""),
    webUrl: String(project.web_url || ""),
    base,
    paths,
    modes,
    truncated,
    packageJson
  };
}

export async function readGitLabFiles(client, repo, paths, maxBytes) {
  const files = new Map();
  const readable = paths.filter((/** @type {string} */ path) =>
    /^100(644|755)$/.test(repo.modes?.get(path) || "100644")
  );
  for (let start = 0; start < readable.length; start += READS_AT_ONCE) {
    await Promise.all(
      readable.slice(start, start + READS_AT_ONCE).map(async (path) => {
        try {
          const text = await client.call(
            `/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(repo.base)}`,
            { raw: true }
          );
          if (new TextEncoder().encode(text).length <= maxBytes) files.set(path, text);
        } catch (error) {
          if (error instanceof GitLabError && [401, 403].includes(error.status)) throw error;
        }
      })
    );
  }
  return files;
}

export async function openGitLabMergeRequest(client, repo, plan, branch) {
  await client.call("/repository/commits", {
    method: "POST",
    body: {
      branch,
      start_branch: repo.base,
      commit_message: plan.commitMessage,
      actions: gitlabCommitActions(plan.files, new Set(repo.paths))
    }
  });
  const mr = await client.call("/merge_requests", {
    method: "POST",
    body: gitlabMergeRequestBody(plan, branch, repo.base)
  });
  return { iid: Number(mr.iid), url: String(mr.web_url || "") };
}
