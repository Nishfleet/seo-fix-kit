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

/** @typedef {(url: string, init?: RequestInit) => Promise<Response>} GitLabFetcher */
/** @typedef {{ site?: string, project: string | number, token: string, refreshToken?: string, expiresAt?: number }} GitLabConfig A sealed tracker_connections config for GitLab */
/** @typedef {{ fetcher?: GitLabFetcher, privateAddressResolver?: (host: string) => Promise<boolean> }} GitLabFetchOptions */
/** @typedef {ReturnType<typeof gitlabClient>} GitLabClient */
/** @typedef {Awaited<ReturnType<typeof readGitLabRepo>>} GitLabRepo */

const TIMEOUT_MS = 20_000;
const READS_AT_ONCE = 6;

export class GitLabError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 0) {
    super(message);
    this.name = "GitLabError";
    this.status = status;
  }
}

/** @param {string} ownerEmail @param {string} provider */
export const trackerSealContext = (ownerEmail, provider) => `tracker:${ownerEmail}:${provider}`;

/** @param {string | undefined} site @param {GitLabFetchOptions} [options] @returns {GitLabFetcher} */
export function guardedGitLabFetcher(site, options = {}) {
  const fetcher = options.fetcher || safeFetch;
  const resolver =
    options.privateAddressResolver || ((/** @type {string} */ host) => resolvesToPrivateAddress(host, safeFetch));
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

/** @param {{ status?: unknown, code?: unknown } | null | undefined} error a thrown value, read for a VendorError's status and code */
export const gitlabSignInRevoked = (error) =>
  [400, 401].includes(Number(error?.status)) && String(error?.code || "") === "invalid_grant";

/** @type {Map<string, Promise<GitLabConfig>>} */
const refreshing = new Map();

/** @param {Env} env @param {Request} request @param {string} ownerEmail @param {GitLabConfig} config @param {GitLabFetcher} [fetcher] @returns {Promise<GitLabConfig>} */
export function freshGitLabConfig(env, request, ownerEmail, config, fetcher) {
  if (!config.refreshToken || Number(config.expiresAt || 0) - 60_000 > Date.now()) return Promise.resolve(config);
  const key = `${ownerEmail}\n${config.refreshToken}`;
  if (!refreshing.has(key)) {
    refreshing.set(
      key,
      refreshGitLabConfig(env, request, ownerEmail, config, fetcher).finally(() => refreshing.delete(key))
    );
  }
  return /** @type {Promise<GitLabConfig>} set just above when missing */ (refreshing.get(key));
}

/** @param {Env} env @param {Request} request @param {string} ownerEmail @param {GitLabConfig} config @param {GitLabFetcher} [fetcher] @returns {Promise<GitLabConfig>} */
async function refreshGitLabConfig(env, request, ownerEmail, config, fetcher) {
  if (!vendorConfigured(env, "gitlab")) throw new GitLabError("Reconnect GitLab with a personal access token.", 401);
  const redirectUri = `${new URL(request.url).origin}/api/connect/gitlab/callback`;
  let fresh;
  try {
    fresh = await refreshVendorToken(
      env,
      "gitlab",
      /** @type {string} freshGitLabConfig only refreshes when there is one */ (config.refreshToken),
      redirectUri,
      fetcher
    );
  } catch (error) {
    if (gitlabSignInRevoked(/** @type {{ status?: unknown, code?: unknown } | null | undefined} */ (error))) {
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

/** @param {Env} env @param {string} ownerEmail @returns {Promise<GitLabConfig | null>} */
export async function loadGitLabConfig(env, ownerEmail) {
  /** @type {{ config_sealed: string } | null} */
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

/** @param {GitLabConfig} config @param {GitLabFetcher} fetcher */
export function gitlabClient(config, fetcher) {
  const site = config.site || GITLAB_DEFAULT_SITE;
  const project = `/projects/${gitlabProjectPath(config.project)}`;
  /** @param {string} path @param {{ method?: string, body?: unknown, raw?: boolean }} [options] @returns {Promise<any>} GitLab's vendor JSON answer, or its text when raw */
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
    if (raw) return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer());
    return response.status === 204 ? null : response.json();
  }
  return { call };
}

/** @param {GitLabClient} client */
export async function readGitLabRepo(client) {
  const project = await client.call("");
  if (project.archived) throw new GitLabError("This project is archived.", 409);
  const base = String(project.default_branch || "");
  if (!base) throw new GitLabError("This project is empty.", 409);
  const head = await client.call(`/repository/branches/${encodeURIComponent(base)}`);
  const baseSha = String(head?.commit?.id || "");
  const ref = encodeURIComponent(baseSha || base);
  /** @type {string[]} */
  const paths = [];
  const modes = new Map();
  let truncated = false;
  for (let page = 1; page <= GITLAB_TREE_PAGES + 1; page += 1) {
    if (page > GITLAB_TREE_PAGES) {
      truncated = true;
      break;
    }
    const batch = await client.call(`/repository/tree?recursive=true&per_page=100&page=${page}&ref=${ref}`);
    for (const entry of batch || []) {
      if (entry.type !== "blob") continue;
      paths.push(String(entry.path));
      modes.set(String(entry.path), String(entry.mode || "100644"));
    }
    if (!batch || batch.length < 100) break;
  }
  /** @type {unknown} */
  let packageJson = null;
  if (paths.includes("package.json")) {
    try {
      const manifest = await client.call(`/repository/files/package.json/raw?ref=${ref}`, { raw: true });
      packageJson = JSON.parse(String(manifest).replace(/^\uFEFF/, ""));
    } catch {
      packageJson = null;
    }
  }
  return {
    fullName: String(project.path_with_namespace || ""),
    webUrl: String(project.web_url || ""),
    base,
    baseSha,
    paths,
    modes,
    truncated,
    packageJson
  };
}

/** @param {GitLabClient} client @param {{ base: string, baseSha?: string, modes?: Map<string, string> }} repo @param {string[]} paths @param {number} maxBytes */
export async function readGitLabFiles(client, repo, paths, maxBytes) {
  /** @type {Map<string, string>} */
  const files = new Map();
  const readable = paths.filter((/** @type {string} */ path) =>
    /^100(644|755)$/.test(repo.modes?.get(path) || "100644")
  );
  for (let start = 0; start < readable.length; start += READS_AT_ONCE) {
    await Promise.all(
      readable.slice(start, start + READS_AT_ONCE).map(async (path) => {
        try {
          const text = await client.call(
            `/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(repo.baseSha || repo.base)}`,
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

/** @param {GitLabClient} client @param {{ base: string, baseSha?: string, paths: string[] }} repo @param {{ commitMessage: string, title: string, body: string, files: Array<{ path: string, content: string, mode?: string }> }} plan @param {string} branch */
export async function openGitLabMergeRequest(client, repo, plan, branch) {
  await client.call("/repository/commits", {
    method: "POST",
    body: {
      branch,
      ...(repo.baseSha ? { start_sha: repo.baseSha } : { start_branch: repo.base }),
      commit_message: plan.commitMessage,
      actions: gitlabCommitActions(plan.files, new Set(repo.paths))
    }
  });
  let mr;
  try {
    mr = await client.call("/merge_requests", {
      method: "POST",
      body: gitlabMergeRequestBody(plan, branch, repo.base)
    });
  } catch (error) {
    const open = await client
      .call(`/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`)
      .catch(() => null);
    mr = Array.isArray(open) ? open[0] : null;
    if (!mr) {
      await client
        .call(`/repository/branches/${encodeURIComponent(branch)}`, { method: "DELETE" })
        .catch((/** @type {GitLabError | undefined} */ deleteError) =>
          console.error("gitlab fix branch cleanup failed", deleteError?.status)
        );
      throw error;
    }
  }
  return { iid: Number(mr.iid), url: String(mr.web_url || "") };
}
