import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { FIX_PROVIDERS, loadFixApplyControls, saveFixApplyControls } from "../lib/fix-apply-controls.js";
import { json, jsonNoStore } from "../lib/http.js";
import { FIX_KINDS, parseControls } from "../../shared/fix-apply/controls.js";

/** @param {Request} request @param {Env} env */
export async function getFixApplyControls(request, env) {
  const admin = await adminAccessStatus(request, env, "read-fix-apply-controls");
  if (!admin.ok) return adminDeniedJson(admin);
  const saved = await loadFixApplyControls(env);
  return jsonNoStore({ ok: true, ...saved, providers: FIX_PROVIDERS, kinds: FIX_KINDS });
}

/** @param {Request} request @param {Env} env */
export async function saveFixApplyControlsRoute(request, env) {
  const admin = await adminAccessStatus(request, env, "save-fix-apply-controls");
  if (!admin.ok) return adminDeniedJson(admin);
  const body = await request.json().catch(() => null);
  const parsed = parseControls(body, FIX_PROVIDERS);
  if ("error" in parsed) return json({ error: parsed.error }, 400);
  await saveFixApplyControls(env, parsed.controls, admin.actorEmail || "");
  await logAdminAction(
    request,
    env,
    "save-fix-apply-controls",
    true,
    admin.actorEmail,
    JSON.stringify(parsed.controls).slice(0, 500)
  );
  return jsonNoStore({ ok: true, controls: parsed.controls });
}
