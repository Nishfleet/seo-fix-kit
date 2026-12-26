import { safeFetch } from "../../shared/url-safety.js";
/** @typedef {Env & { GITHUB_APP_SLUG: string, GITHUB_APP_CLIENT_ID: string, GITHUB_APP_CLIENT_SECRET: string, GITHUB_APP_PRIVATE_KEY: string }} GitHubAppEnv The Worker's bindings once githubAppConfigured says the app's four keys are set */
/** @typedef {{ fullName: string, base: string, baseSha: string, baseTreeSha: string, paths: string[], modes: Map<string, string>, truncated: boolean, packageJson: unknown }} RepoSnapshot */
/** @typedef {{ files: { path: string, mode?: string, content: string }[], commitMessage: string, title: string, body: string }} PullPlan */

const API = "https://api.github.com";
const USER_AGENT = "seo-fix-kit";

export class GitHubError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

/** @param {Partial<Env>} env */
export function githubAppConfigured(env) {
  return Boolean(
    env.GITHUB_APP_SLUG && env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET && env.GITHUB_APP_PRIVATE_KEY
  );
}

/** @param {GitHubAppEnv} env @param {string} state */
export function installUrl(env, state) {
  return `https://github.com/apps/${encodeURIComponent(env.GITHUB_APP_SLUG)}/installations/new?state=${encodeURIComponent(state)}`;
}

/** @param {Uint8Array} bytes */
function base64url(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @param {number} length @returns {number[]} */
function derLength(length) {
  if (length < 0x80) return [length];
  /** @type {number[]} */
  const bytes = [];
  for (let rest = length; rest > 0; rest >>= 8) bytes.unshift(rest & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

/** @param {number} tag @param {Uint8Array} content */
const derSequence = (tag, content) => Uint8Array.from([tag, ...derLength(content.length), ...content]);

/** @param {string} pem */
function pemToPkcs8(pem) {
  const text = pem.replace(/\\n/g, "\n");
  const match = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (RSA )?PRIVATE KEY-----/.exec(text);
  if (!match) throw new Error("GITHUB_APP_PRIVATE_KEY is not a PEM private key.");
  const der = Uint8Array.from(atob(match[2].replace(/\s+/g, "")), (char) => char.charCodeAt(0));
  if (!match[1]) return der;
  const version = [0x02, 0x01, 0x00];
  const algorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const key = derSequence(0x04, der);
  return derSequence(0x30, Uint8Array.from([...version, ...algorithm, ...key]));
}

/** @param {GitHubAppEnv} env */
async function appJwt(env) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(env.GITHUB_APP_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const encoder = new TextEncoder();
  const header = base64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64url(
    encoder.encode(JSON.stringify({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: env.GITHUB_APP_CLIENT_ID }))
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
}

const GITHUB_TIMEOUT_MS = 15_000;

/** @param {string} path @param {{ token: string, method?: string, body?: unknown, scheme?: string }} request @returns {Promise<any>} GitHub's JSON answer, or null for 204 */
async function api(path, { token, method = "GET", body, scheme = "Bearer" }) {
  const response = await safeFetch(`${API}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `${scheme} ${token}`,
      "user-agent": USER_AGENT,
      "x-github-api-version": "2022-11-28",
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS)
  });
  if (response.status === 204) return null;
  /** @type {any} */
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GitHubError(
      `GitHub ${method} ${path.split("?")[0]} failed: ${payload?.message || response.status}`,
      response.status
    );
  }
  return payload;
}

/** @param {GitHubAppEnv} env @param {string} code */
export async function exchangeUserCode(env, code) {
  const response = await safeFetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": USER_AGENT },
    body: JSON.stringify({ client_id: env.GITHUB_APP_CLIENT_ID, client_secret: env.GITHUB_APP_CLIENT_SECRET, code }),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS)
  });
  /** @type {any} */
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) {
    throw new GitHubError(
      `GitHub sign-in failed: ${payload.error_description || payload.error || response.status}`,
      401
    );
  }
  return String(payload.access_token);
}

/** @param {GitHubAppEnv} env @param {string} userToken */
export async function revokeUserToken(env, userToken) {
  try {
    await api(`/applications/${encodeURIComponent(env.GITHUB_APP_CLIENT_ID)}/token`, {
      method: "DELETE",
      token: btoa(`${env.GITHUB_APP_CLIENT_ID}:${env.GITHUB_APP_CLIENT_SECRET}`),
      scheme: "Basic",
      body: { access_token: userToken }
    });
  } catch (error) {
    console.warn(
      "github user token revoke failed; it expires on its own",
      /** @type {Error | undefined} */ (error)?.message
    );
  }
}

const MAX_PAGES = 10;

/** @param {string} userToken */
export async function signedInUser(userToken) {
  const user = await api("/user", { token: userToken });
  const id = Number(user?.id);
  if (!Number.isSafeInteger(id) || id <= 0 || !user?.login) {
    throw new GitHubError("GitHub didn't say who signed in.", 502);
  }
  return { id, login: String(user.login) };
}

const PUSH_ROLES = new Set(["admin", "maintain", "write"]);

/** @param {string} token
 * @param {string} fullName
 * @param {{ id: number, login: string }} user
 */
export async function canStillPush(token, fullName, user) {
  try {
    const result = await api(`/repos/${fullName}/collaborators/${encodeURIComponent(user.login)}/permission`, {
      token
    });
    if (Number(result?.user?.id) !== Number(user.id)) return false;
    return PUSH_ROLES.has(String(result?.permission || "")) || PUSH_ROLES.has(String(result?.role_name || ""));
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return false;
    throw error;
  }
}

/** @param {string} userToken */
export async function pushableRepos(userToken) {
  /** @type {{ repoId: number, fullName: string, installationId: number, accountLogin: string }[]} */
  const repos = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await api(`/user/installations?per_page=100&page=${page}`, { token: userToken });
    const installations = result?.installations || [];
    for (const installation of installations) {
      for (let repoPage = 1; repoPage <= MAX_PAGES; repoPage += 1) {
        const listing = await api(
          `/user/installations/${Number(installation.id)}/repositories?per_page=100&page=${repoPage}`,
          { token: userToken }
        );
        const batch = listing?.repositories || [];
        for (const repo of batch) {
          if (repo.archived || !(repo.permissions?.push || repo.permissions?.admin)) continue;
          repos.push({
            repoId: Number(repo.id),
            fullName: String(repo.full_name),
            installationId: Number(installation.id),
            accountLogin: String(installation.account?.login || "")
          });
        }
        if (batch.length < 100) break;
      }
    }
    if (installations.length < 100) break;
  }
  return repos;
}

/** @param {GitHubAppEnv} env @param {unknown} installationId @param {unknown} repoId */
export async function repoToken(env, installationId, repoId) {
  const result = await api(`/app/installations/${Number(installationId)}/access_tokens`, {
    method: "POST",
    token: await appJwt(env),
    body: { repository_ids: [Number(repoId)], permissions: { contents: "write", pull_requests: "write" } }
  });
  return String(result.token);
}

/** @param {string} token @param {unknown} repoId @returns {Promise<RepoSnapshot>} */
export async function readRepo(token, repoId) {
  const repo = await api(`/repositories/${Number(repoId)}`, { token });
  if (repo.archived) throw new GitHubError("This repository is archived.", 409);
  const fullName = String(repo.full_name);
  const base = String(repo.default_branch);
  const ref = await api(`/repos/${fullName}/git/ref/heads/${base.split("/").map(encodeURIComponent).join("/")}`, {
    token
  });
  const baseSha = String(ref.object.sha);
  const commit = await api(`/repos/${fullName}/git/commits/${baseSha}`, { token });
  const tree = await api(`/repos/${fullName}/git/trees/${commit.tree.sha}?recursive=1`, { token });
  /** @type {{ type?: string, path?: string, mode?: string }[]} */
  const blobs = (tree.tree || []).filter((/** @type {{ type?: string }} */ entry) => entry.type === "blob");
  const paths = blobs.map((entry) => String(entry.path));
  const modes = new Map(blobs.map((entry) => [String(entry.path), String(entry.mode || "100644")]));
  /** @type {unknown} */
  let packageJson = null;
  if (paths.includes("package.json")) {
    try {
      const file = await api(`/repos/${fullName}/contents/package.json?ref=${baseSha}`, { token });
      const bytes = Uint8Array.from(atob(String(file.content || "").replace(/\s+/g, "")), (char) => char.charCodeAt(0));
      packageJson = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      packageJson = null;
    }
  }
  return {
    fullName,
    base,
    baseSha,
    baseTreeSha: String(commit.tree.sha),
    paths,
    modes,
    truncated: Boolean(tree.truncated),
    packageJson
  };
}

const TEMPLATE_READS_AT_ONCE = 6;

/** @param {string} token @param {RepoSnapshot} repo @param {string[]} paths @param {number} maxBytes */
export async function readTextFiles(token, repo, paths, maxBytes) {
  /** @type {Map<string, string>} */
  const files = new Map();
  const readable = paths.filter((path) => /^100(644|755)$/.test(repo.modes.get(path) || "100644"));
  for (let start = 0; start < readable.length; start += TEMPLATE_READS_AT_ONCE) {
    await Promise.all(
      readable.slice(start, start + TEMPLATE_READS_AT_ONCE).map(async (path) => {
        try {
          const encoded = path.split("/").map(encodeURIComponent).join("/");
          const file = await api(`/repos/${repo.fullName}/contents/${encoded}?ref=${repo.baseSha}`, { token });
          if (file?.type !== "file" || file.encoding !== "base64" || Number(file.size) > maxBytes) return;
          const bytes = Uint8Array.from(atob(String(file.content || "").replace(/\s+/g, "")), (char) =>
            char.charCodeAt(0)
          );
          files.set(path, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
        } catch (error) {
          if (error instanceof GitHubError && [401, 403].includes(error.status)) throw error;
        }
      })
    );
  }
  return files;
}

/** @param {string} token @param {RepoSnapshot} repo @param {PullPlan} plan @param {string} branch @returns {Promise<{ number: number, url: string }>} */
export async function openPullRequest(token, repo, plan, branch) {
  const tree = await api(`/repos/${repo.fullName}/git/trees`, {
    method: "POST",
    token,
    body: {
      base_tree: repo.baseTreeSha,
      tree: plan.files.map((file) => ({
        path: file.path,
        mode: file.mode || "100644",
        type: "blob",
        content: file.content
      }))
    }
  });
  const commit = await api(`/repos/${repo.fullName}/git/commits`, {
    method: "POST",
    token,
    body: { message: plan.commitMessage, tree: tree.sha, parents: [repo.baseSha] }
  });
  await api(`/repos/${repo.fullName}/git/refs`, {
    method: "POST",
    token,
    body: { ref: `refs/heads/${branch}`, sha: commit.sha }
  });
  /** @type {any} */
  let pull;
  try {
    pull = await api(`/repos/${repo.fullName}/pulls`, {
      method: "POST",
      token,
      body: { title: plan.title, head: branch, base: repo.base, body: plan.body, maintainer_can_modify: true }
    });
  } catch (error) {
    const existing = await openPullForBranch(token, repo, branch).catch(() => null);
    if (existing) return existing;
    await api(`/repos/${repo.fullName}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: "DELETE",
      token
    }).catch((/** @type {GitHubError | undefined} */ deleteError) =>
      console.error("github fix branch cleanup failed", deleteError?.status || deleteError?.message)
    );
    throw error;
  }
  return { number: Number(pull.number), url: String(pull.html_url) };
}

/** @param {string} token @param {RepoSnapshot} repo @param {string} branch */
async function openPullForBranch(token, repo, branch) {
  const owner = repo.fullName.split("/")[0];
  const pulls = await api(
    `/repos/${repo.fullName}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=1`,
    { token }
  );
  const [pull] = Array.isArray(pulls) ? pulls : [];
  return pull ? { number: Number(pull.number), url: String(pull.html_url) } : null;
}
