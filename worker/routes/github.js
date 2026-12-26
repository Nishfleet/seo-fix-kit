import { opsFromDrafts } from "../../shared/ai-page-fixes.js";
import { pausedWriteResponse } from "../lib/fix-apply-controls.js";
import { opsFromRepairItems } from "../../shared/fix-apply/ops.js";
import { loadAiDrafts } from "../lib/ai-page-fixes.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { MAX_TEMPLATE_BYTES, templatePathsToRead } from "../../shared/fix-apply/repo-templates.js";
import { fixBranchName, MAX_PLAN_BYTES, planBytes, planFixPullRequest } from "../../shared/github-fix-pr.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  canStillPush,
  exchangeUserCode,
  GitHubError,
  githubAppConfigured,
  installUrl,
  openPullRequest,
  pushableRepos,
  readRepo,
  readTextFiles,
  repoToken,
  revokeUserToken,
  signedInUser
} from "../lib/github-app.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../lib/http.js";
import { checkQuotaSet, constantTimeEqual, randomToken, releaseQuotaSet, sha256Hex } from "../lib/security.js";
import { dayWindow, isoSecondsFromNow, isSafeReportId } from "../lib/text.js";
import { ensureRepairQueueRows } from "../lib/repair-agent-actions.js";
import { fixKitContext } from "./fix-kit.js";

/** @typedef {import("../lib/github-app.js").GitHubAppEnv} GitHubAppEnv */
/** @typedef {import("../lib/github-app.js").RepoSnapshot} RepoSnapshot */
/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} BetaAccess */
/** @typedef {Exclude<Awaited<ReturnType<typeof fixKitContext>>, { response: Response }>} UnlockedContext */
/** @typedef {{ repo_id: number, installation_id: number, github_user_id: number, github_login: string }} RepoGrantRow */

export const STATE_COOKIE = "sfk_github_state";
const CALLBACK_PATH = "/api/github/callback";
const STATE_TTL_SECONDS = 600;
const CLAIM_TTL_SECONDS = 600;
export const PULL_REQUESTS_PER_DAY = 20;

const notConfigured = () =>
  jsonNoStore({ error: "GitHub pull requests are not set up on this server yet.", code: "GITHUB_NOT_CONFIGURED" }, 503);

/** @param {Request} request @param {string} value @param {number} maxAge */
const stateCookie = (request, value, maxAge) =>
  [
    `${STATE_COOKIE}=${value}`,
    `Path=${CALLBACK_PATH}`,
    `Max-Age=${maxAge}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(new URL(request.url).protocol === "https:" ? ["Secure"] : [])
  ].join("; ");

/** @param {Request} request @param {string} path @param {string} result */
function redirect(request, path, result) {
  const location = new URL(path, request.url);
  location.searchParams.set("github", result);
  return new Response(null, {
    status: 302,
    headers: secureHeaders({
      location: location.toString(),
      "cache-control": "no-store",
      "set-cookie": stateCookie(request, "", 0)
    })
  });
}

/** @param {Request} request @returns {Promise<Record<string, unknown>>} */
async function readBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

/** @param {Env} env @param {string} ownerEmail */
async function ownerGrants(env, ownerEmail) {
  /** @type {D1Result<{ repo_id: number, repo_full_name: string, account_login: string }>} */
  const { results } = await env.WAITLIST_DB.prepare(
    `SELECT repo_id, repo_full_name, account_login FROM github_repo_grants WHERE owner_email = ? ORDER BY
      lower(repo_full_name)`
  )
    .bind(ownerEmail)
    .all();
  return results.map((row) => ({ id: row.repo_id, fullName: row.repo_full_name, account: row.account_login }));
}

/** @param {Request} request @param {Env} env */
export async function getGitHubConnection(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!githubAppConfigured(env)) return jsonNoStore({ ok: true, configured: false, repos: [] });
  return jsonNoStore({ ok: true, configured: true, repos: await ownerGrants(env, access.ownerEmail) });
}

/** @param {Request} request @param {Env} env */
export async function startGitHubConnect(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!githubAppConfigured(env)) return notConfigured();
  const body = await readBody(request);
  const reportId = isSafeReportId(body.reportId) ? String(body.reportId) : "";
  const state = randomToken();
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM github_connect_states WHERE expires_at <= ?`).bind(now),
    env.WAITLIST_DB.prepare(
      `INSERT INTO github_connect_states (state_hash, owner_email, member_email, report_id, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(
      await sha256Hex(state),
      access.ownerEmail,
      access.memberEmail || access.ownerEmail,
      reportId,
      now,
      isoSecondsFromNow(STATE_TTL_SECONDS)
    )
  ]);
  const response = jsonNoStore({ ok: true, url: installUrl(/** @type {GitHubAppEnv} */ (env), state) });
  response.headers.append("set-cookie", stateCookie(request, state, STATE_TTL_SECONDS));
  return response;
}

/** @param {Request} request @param {Env} env */
export async function finishGitHubConnect(request, env) {
  const url = new URL(request.url);
  const fallback = "/beta/reports";
  if (!githubAppConfigured(env)) return redirect(request, fallback, "unavailable");
  const state = url.searchParams.get("state") || "";
  const cookie = cookieValue(request, STATE_COOKIE);
  if (!state || !constantTimeEqual(state, cookie)) return redirect(request, fallback, "expired");
  /** @type {{ owner_email: string, member_email: string | null, report_id: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `DELETE FROM github_connect_states WHERE state_hash = ? AND expires_at > ? RETURNING owner_email, member_email,
      report_id`
  )
    .bind(await sha256Hex(state), new Date().toISOString())
    .first();
  if (!row?.owner_email) return redirect(request, fallback, "expired");
  const back = row.report_id ? `/beta/reports/${encodeURIComponent(row.report_id)}` : fallback;
  if (url.searchParams.get("setup_action") === "request") return redirect(request, back, "requested");
  const code = url.searchParams.get("code") || "";
  if (!code) return redirect(request, back, "cancelled");

  /** @type {Awaited<ReturnType<typeof pushableRepos>>} */
  let repos;
  /** @type {Awaited<ReturnType<typeof signedInUser>>} */
  let user;
  try {
    const appEnv = /** @type {GitHubAppEnv} */ (env);
    const userToken = await exchangeUserCode(appEnv, code);
    try {
      user = await signedInUser(userToken);
      repos = await pushableRepos(userToken);
    } finally {
      await revokeUserToken(appEnv, userToken);
    }
  } catch (error) {
    console.error("github connect failed", /** @type {Error | undefined} */ (error)?.message);
    return redirect(request, back, "failed");
  }

  const grantedAt = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM github_repo_grants WHERE owner_email = ?`).bind(row.owner_email),
    ...repos.map((repo) =>
      env.WAITLIST_DB.prepare(
        `INSERT OR REPLACE INTO github_repo_grants (owner_email, repo_id, repo_full_name, installation_id,
          account_login, github_user_id, github_login, granted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        row.owner_email,
        repo.repoId,
        repo.fullName,
        repo.installationId,
        repo.accountLogin,
        user.id,
        user.login,
        grantedAt
      )
    )
  ]);
  if (repos.length) {
    await recordWorkspaceEvent(env, request, {
      ownerEmail: row.owner_email,
      action: "github.connected",
      target: `${repos.length} repositor${repos.length === 1 ? "y" : "ies"} as ${user.login}`,
      actor: row.member_email || row.owner_email
    });
  }
  return redirect(request, back, repos.length ? "connected" : "no-repos");
}

/** @param {Request} request @param {Env} env */
export async function disconnectGitHub(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await env.WAITLIST_DB.prepare(`DELETE FROM github_repo_grants WHERE owner_email = ?`).bind(access.ownerEmail).run();
  return jsonNoStore({ ok: true, repos: [] });
}

/** @param {string} error @param {number} status */
const reconnect = (error, status) => jsonNoStore({ error, code: "GITHUB_RECONNECT" }, status);

/** @param {Env} env @param {string} ownerEmail @param {number} repoId */
async function dropGrant(env, ownerEmail, repoId) {
  await env.WAITLIST_DB.prepare(`DELETE FROM github_repo_grants WHERE owner_email = ? AND repo_id = ?`)
    .bind(ownerEmail, repoId)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} reportId @param {number} repoId */
async function claimPullRequest(env, ownerEmail, reportId, repoId) {
  const now = new Date().toISOString();
  const [, inserted] = await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `DELETE FROM github_fix_pr_claims WHERE owner_email = ? AND report_id = ? AND repo_id = ? AND claimed_at <= ?`
    ).bind(ownerEmail, reportId, repoId, isoSecondsFromNow(-CLAIM_TTL_SECONDS)),
    env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO github_fix_pr_claims (owner_email, report_id, repo_id, claimed_at) VALUES (?, ?, ?, ?)`
    ).bind(ownerEmail, reportId, repoId, now)
  ]);
  if (!inserted?.meta?.changes) return null;
  return {
    release: () =>
      env.WAITLIST_DB.prepare(
        `DELETE FROM github_fix_pr_claims WHERE owner_email = ? AND report_id = ? AND repo_id = ? AND claimed_at = ?`
      )
        .bind(ownerEmail, reportId, repoId, now)
        .run()
  };
}

/** @param {Env} env @param {{ ownerEmail: string, reportId: string, repoId: number, repo: RepoSnapshot, branch: string, pull: { number: number, url: string }, plan: ReturnType<typeof planFixPullRequest> }} record */
async function recordPullRequest(env, { ownerEmail, reportId, repoId, repo, branch, pull, plan }) {
  const statement = env.WAITLIST_DB.prepare(
    `INSERT INTO github_fix_pull_requests (id, owner_email, report_id, repo_id, repo_full_name, branch, pr_number,
      pr_url, files_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(),
    ownerEmail,
    reportId,
    repoId,
    repo.fullName,
    branch,
    pull.number,
    pull.url,
    JSON.stringify(plan.files.map((/** @type {{ path: string }} */ file) => file.path)),
    new Date().toISOString()
  );
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await statement.run();
      return;
    } catch (error) {
      console.error("github pull request record failed", attempt, /** @type {Error | undefined} */ (error)?.message);
    }
  }
}

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {import("../lib/repair-agent-actions.js").RepairReport | undefined} report */
async function templateOps(env, access, reportId, report) {
  try {
    return opsFromDrafts(
      await loadAiDrafts(env, access.ownerEmail, reportId),
      opsFromRepairItems(await ensureRepairQueueRows(env, access, reportId, report))
    );
  } catch (error) {
    console.warn(
      "fix pull request: page fixes unavailable, sending fix files only",
      /** @type {Error | undefined} */ (error)?.message
    );
    return [];
  }
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function createFixPullRequest(request, env, params) {
  if (!githubAppConfigured(env)) return notConfigured();
  const context = await fixKitContext(request, env, params);
  if (context.response) return context.response;
  if (!context.unlocked) {
    return jsonNoStore(
      { error: "Fix pull requests come with the Fix Pack for this report.", code: "FIX_KIT_LOCKED" },
      402
    );
  }
  const paused = await pausedWriteResponse(env, "github", "GitHub");
  if (paused) return paused;
  const { access } = context;
  const body = await readBody(request);
  const repoId = Number(body.repoId);
  if (!Number.isSafeInteger(repoId) || repoId <= 0) return jsonNoStore({ error: "Choose a repository." }, 400);
  /** @type {RepoGrantRow | null} */
  const grant = await env.WAITLIST_DB.prepare(
    `SELECT repo_id, installation_id, github_user_id, github_login FROM github_repo_grants WHERE owner_email = ?
      AND repo_id = ? LIMIT 1`
  )
    .bind(access.ownerEmail, repoId)
    .first();
  if (!grant) {
    return jsonNoStore(
      { error: "Connect GitHub with an account that can push to this repository.", code: "GITHUB_REPO_NOT_GRANTED" },
      403
    );
  }
  if (!Number(grant.github_user_id) || !grant.github_login) {
    await env.WAITLIST_DB.prepare(`DELETE FROM github_repo_grants WHERE owner_email = ? AND github_user_id = 0`)
      .bind(access.ownerEmail)
      .run();
    return reconnect(
      "Connect GitHub again so SEO Fix Kit can check that your GitHub account can still push to this repository.",
      409
    );
  }
  const claim = await claimPullRequest(env, access.ownerEmail, params.id, repoId);
  if (!claim) {
    return jsonNoStore(
      {
        error: "A pull request for this report is already being opened in that repository. It will show here shortly.",
        code: "GITHUB_PR_IN_PROGRESS"
      },
      409
    );
  }
  try {
    return await openClaimedPullRequest(request, env, params, context, grant, repoId);
  } finally {
    await claim.release().catch((error) => console.error("github pull request claim release failed", error?.message));
  }
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params @param {UnlockedContext} context @param {RepoGrantRow} grant @param {number} repoId */
async function openClaimedPullRequest(request, env, params, context, grant, repoId) {
  const { access } = context;
  const day = dayWindow(new Date());
  const quotaChecks = [
    {
      bucket: `github-pr:${await sha256Hex(access.ownerEmail)}:${day.key}`,
      limit: PULL_REQUESTS_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `You can open ${PULL_REQUESTS_PER_DAY} fix pull requests a day. Try again tomorrow.`
    }
  ];
  const quota = await checkQuotaSet(env, quotaChecks);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const reportUrl = new URL(`/beta/reports/${encodeURIComponent(params.id)}`, request.url).toString();
  try {
    const token = await repoToken(/** @type {GitHubAppEnv} */ (env), grant.installation_id, repoId);
    const repo = await readRepo(token, repoId);
    if (!(await canStillPush(token, repo.fullName, { id: grant.github_user_id, login: grant.github_login }))) {
      await releaseQuotaSet(env, quotaChecks);
      await dropGrant(env, access.ownerEmail, repoId);
      return reconnect(
        `The GitHub account ${grant.github_login} can no longer push to ${repo.fullName}, so no pull request was opened. Connect GitHub again with an account that can.`,
        403
      );
    }
    const ops = await templateOps(env, access, params.id, context.report);
    const templates = await readTextFiles(token, repo, templatePathsToRead(ops, repo), MAX_TEMPLATE_BYTES);
    const plan = planFixPullRequest(context.report, { ...repo, reportUrl, ops, templates });
    if (!plan.files.length) {
      await releaseQuotaSet(env, quotaChecks);
      return jsonNoStore(
        {
          error:
            "Nothing in this report can be changed in your repository automatically, so no pull request was opened. Download the Fix Kit instead.",
          code: "NO_CODE_CHANGES"
        },
        422
      );
    }
    if (planBytes(plan) > MAX_PLAN_BYTES) {
      await releaseQuotaSet(env, quotaChecks);
      return jsonNoStore({ error: "The fix files are too large for one pull request. Download the zip instead." }, 413);
    }
    const branch = fixBranchName(context.report, params.id, new Date());
    const pull = await openPullRequest(token, repo, plan, branch);
    await recordPullRequest(env, {
      ownerEmail: access.ownerEmail,
      reportId: params.id,
      repoId,
      repo,
      branch,
      pull,
      plan
    });
    return jsonNoStore({
      ok: true,
      pullRequest: {
        ...pull,
        repo: repo.fullName,
        branch,
        live: plan.live,
        edited: plan.edited.map((/** @type {{ path: string }} */ edit) => edit.path),
        leftForYou: plan.templateSkipped.length,
        keptInKit: plan.keptInKit
      }
    });
  } catch (error) {
    await releaseQuotaSet(env, quotaChecks).catch((releaseError) =>
      console.error("github pull request quota release failed", releaseError)
    );
    if (
      error instanceof GitHubError &&
      (error.status === 429 || (error.status === 403 && /rate limit|abuse|secondary/i.test(error.message || "")))
    ) {
      return jsonNoStore({ error: "GitHub is rate limiting requests right now. Try again in a few minutes." }, 503);
    }
    if (error instanceof GitHubError && [401, 403, 404].includes(error.status)) {
      await dropGrant(env, access.ownerEmail, repoId);
      return reconnect("SEO Fix Kit can no longer reach that repository. Connect GitHub again.", 409);
    }
    if (error instanceof GitHubError && error.status === 409) {
      return jsonNoStore({ error: "That repository is archived or empty, so a pull request can't be opened." }, 409);
    }
    console.error("github pull request failed", /** @type {Error | undefined} */ (error)?.message);
    return jsonNoStore({ error: "GitHub didn't accept the pull request. Try again in a minute." }, 502);
  }
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function listFixPullRequests(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  /** @type {D1Result<{ repo_full_name: string, pr_number: number, pr_url: string, created_at: string }>} */
  const { results } = await env.WAITLIST_DB.prepare(
    `SELECT repo_full_name, pr_number, pr_url, created_at FROM github_fix_pull_requests WHERE owner_email = ? AND
      report_id = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(access.ownerEmail, params.id)
    .all();
  return jsonNoStore({
    ok: true,
    pullRequests: results.map((row) => ({
      repo: row.repo_full_name,
      number: row.pr_number,
      url: row.pr_url,
      createdAt: row.created_at
    }))
  });
}
