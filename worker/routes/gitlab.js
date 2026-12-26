import { opsFromDrafts } from "../../shared/ai-page-fixes.js";
import { pausedWriteResponse } from "../lib/fix-apply-controls.js";
import { opsFromRepairItems } from "../../shared/fix-apply/ops.js";
import { loadAiDrafts } from "../lib/ai-page-fixes.js";
import { MAX_TEMPLATE_BYTES, templatePathsToRead } from "../../shared/fix-apply/repo-templates.js";
import { fixBranchName, MAX_PLAN_BYTES, planBytes, planFixPullRequest } from "../../shared/github-fix-pr.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  GitLabError,
  freshGitLabConfig,
  gitlabClient,
  guardedGitLabFetcher,
  loadGitLabConfig,
  openGitLabMergeRequest,
  readGitLabFiles,
  readGitLabRepo
} from "../lib/gitlab.js";
import { jsonNoStore } from "../lib/http.js";
import { ensureRepairQueueRows } from "../lib/repair-agent-actions.js";
import { checkQuotaSet, releaseQuotaSet, sha256Hex } from "../lib/security.js";
import { dayWindow } from "../lib/text.js";
import { fixKitContext } from "./fix-kit.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} BetaAccess */
/** @typedef {import("../lib/gitlab.js").GitLabConfig} GitLabConfig */

export const MERGE_REQUESTS_PER_DAY = 20;

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {import("../lib/repair-agent-actions.js").RepairReport | undefined} report */
async function templateOps(env, access, reportId, report) {
  try {
    return opsFromDrafts(
      await loadAiDrafts(env, access.ownerEmail, reportId),
      opsFromRepairItems(await ensureRepairQueueRows(env, access, reportId, report))
    );
  } catch {
    return [];
  }
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params @param {import("../lib/gitlab.js").GitLabFetchOptions} [options] */
export async function createGitLabMergeRequest(request, env, params, options = {}) {
  const context = await fixKitContext(request, env, params);
  if (context.response) return context.response;
  if (!context.unlocked)
    return jsonNoStore(
      { error: "Fix merge requests come with the Fix Pack for this report.", code: "FIX_KIT_LOCKED" },
      402
    );
  const paused = await pausedWriteResponse(env, "gitlab", "GitLab");
  if (paused) return paused;
  const { access } = context;
  /** @type {GitLabConfig | null} */
  let config;
  try {
    config = await loadGitLabConfig(env, access.ownerEmail);
  } catch (error) {
    if (!(error instanceof GitLabError)) console.error("GitLab settings didn't load", error);
    const message = error instanceof GitLabError ? error.message : "Reconnect GitLab. Its saved details can’t be read.";
    return jsonNoStore({ error: message, code: "GITLAB_RECONNECT" }, 409);
  }
  if (!config)
    return jsonNoStore(
      { error: "Connect GitLab first, under “Send to your team”.", code: "GITLAB_NOT_CONNECTED" },
      409
    );

  const day = dayWindow(new Date());
  const quotaChecks = [
    {
      bucket: `gitlab-mr:${await sha256Hex(access.ownerEmail)}:${day.key}`,
      limit: MERGE_REQUESTS_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `You can open ${MERGE_REQUESTS_PER_DAY} fix merge requests a day. Try again tomorrow.`
    }
  ];
  const quota = await checkQuotaSet(env, quotaChecks);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  try {
    config = await freshGitLabConfig(env, request, access.ownerEmail, config, options.fetcher);
    const client = gitlabClient(config, guardedGitLabFetcher(config.site, options));
    const repo = await readGitLabRepo(client);
    const ops = await templateOps(env, access, params.id, context.report);
    const templates = await readGitLabFiles(client, repo, templatePathsToRead(ops, repo), MAX_TEMPLATE_BYTES);
    const reportUrl = new URL(`/beta/reports/${encodeURIComponent(params.id)}`, request.url).toString();
    const plan = planFixPullRequest(context.report, { ...repo, reportUrl, ops, templates });
    if (!plan.files.length) {
      await releaseQuotaSet(env, quotaChecks);
      return jsonNoStore(
        {
          error:
            "Nothing in this report can be changed in your repository automatically, so no merge request was opened. Download the Fix Kit instead.",
          code: "NO_CODE_CHANGES"
        },
        422
      );
    }
    if (planBytes(plan) > MAX_PLAN_BYTES) {
      await releaseQuotaSet(env, quotaChecks);
      return jsonNoStore(
        { error: "The fix files are too large for one merge request. Download the zip instead." },
        413
      );
    }
    const branch = fixBranchName(context.report, params.id, new Date());
    const mr = await openGitLabMergeRequest(client, repo, plan, branch);
    const record = env.WAITLIST_DB.prepare(
      `INSERT INTO gitlab_merge_requests (id, owner_email, report_id, project, branch, mr_iid, mr_url, files_json,
        created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      access.ownerEmail,
      params.id,
      repo.fullName || String(config.project),
      branch,
      mr.iid,
      mr.url,
      JSON.stringify(plan.files.map((/** @type {{ path: string }} */ file) => file.path)),
      new Date().toISOString()
    );
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await record.run();
        break;
      } catch (error) {
        console.error("gitlab merge request record failed", attempt, /** @type {Error | undefined} */ (error)?.message);
      }
    }
    return jsonNoStore({
      ok: true,
      mergeRequest: {
        ...mr,
        project: repo.fullName,
        branch,
        live: plan.live,
        edited: plan.edited.map((/** @type {{ path: string }} */ edit) => edit.path),
        leftForYou: plan.templateSkipped.length
      }
    });
  } catch (error) {
    await releaseQuotaSet(env, quotaChecks).catch(() => {});
    if (error instanceof GitLabError && [401, 403].includes(error.status))
      return jsonNoStore(
        {
          error: "GitLab refused the token. Connect GitLab again with a token that has the api scope.",
          code: "GITLAB_RECONNECT"
        },
        409
      );
    if (error instanceof GitLabError && error.status === 404)
      return jsonNoStore({ error: "GitLab can’t find that project with this token. Check the project path." }, 409);
    if (error instanceof GitLabError && [400, 409].includes(error.status))
      return jsonNoStore({ error: error.message.replace(/^GitLab [A-Z]+ [^:]*: /, "") }, 409);
    if (error instanceof GitLabError && error.status === 429)
      return jsonNoStore({ error: "GitLab is rate limiting requests right now. Try again in a few minutes." }, 503);
    console.error("gitlab merge request failed", error instanceof GitLabError ? error.status : "unknown");
    return jsonNoStore({ error: "GitLab didn’t accept the merge request. Try again in a minute." }, 502);
  }
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function listGitLabMergeRequests(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const [rows, connected] = await Promise.all([
    /** @type {Promise<D1Result<{ project: string, mr_iid: number, mr_url: string, created_at: string }>>} */ (
      env.WAITLIST_DB.prepare(
        `SELECT project, mr_iid, mr_url, created_at FROM gitlab_merge_requests WHERE owner_email = ? AND report_id = ?
        ORDER BY created_at DESC LIMIT 20`
      )
        .bind(access.ownerEmail, params.id)
        .all()
    ),
    env.WAITLIST_DB.prepare(
      `SELECT label FROM tracker_connections WHERE owner_email = ? AND provider = 'gitlab' LIMIT 1`
    )
      .bind(access.ownerEmail)
      .first()
  ]);
  return jsonNoStore({
    ok: true,
    connected: connected ? connected.label : "",
    mergeRequests: (rows.results || []).map((row) => ({
      project: row.project,
      iid: row.mr_iid,
      url: row.mr_url,
      createdAt: row.created_at
    }))
  });
}
