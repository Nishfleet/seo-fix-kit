import { GbpPostError, cancelGbpPost, createGbpPost, listGbpPosts } from "../lib/gbp-posts.js";
import { jsonNoStore } from "../lib/http.js";
import { pathPart, paidLocalSite } from "./local-report.js";

/** @param {Request} request
 * @param {Env} env */
const loadSite = (request, env) => paidLocalSite(request, env, "Google posts come with a paid plan.");

/** @param {Request} request
 * @param {Env} env */
export async function getReportGbpPosts(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, posts: await listGbpPosts(env, loaded.ownerEmail, loaded.site) });
}

/** @param {Request} request
 * @param {Env} env */
export async function createReportGbpPost(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  try {
    const post = await createGbpPost(env, loaded.ownerEmail, loaded.site, body || {});
    if (post.status === "failed")
      return jsonNoStore({ error: post.error || "Google didn't take the post.", post }, 400);
    return jsonNoStore({ ok: true, post });
  } catch (error) {
    if (error instanceof GbpPostError) return jsonNoStore({ error: error.message }, error.status);
    throw error;
  }
}

/** @param {Request} request
 * @param {Env} env */
export async function cancelReportGbpPost(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  const id = pathPart(request, 5);
  const cancelled = await cancelGbpPost(env, loaded.ownerEmail, loaded.site, id);
  return cancelled ? jsonNoStore({ ok: true }) : jsonNoStore({ error: "That post isn't scheduled any more." }, 404);
}
