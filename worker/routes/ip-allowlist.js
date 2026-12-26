import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { clientIp, loadAllowlist, saveAllowlist } from "../lib/ip-allowlist.js";
import { body, flag, parseJsonBody, text, z } from "../lib/validation.js";
import { MAX_ALLOWLIST_ENTRIES, ipAllowed, normalizeAllowlist } from "../../shared/ip-allowlist.js";

const AllowlistBody = body({
  cidrs: z.array(text(80)).max(MAX_ALLOWLIST_ENTRIES * 4),
  confirmLockout: flag()
});

async function allowlistResponse(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  extra = {}
) {
  const cidrs = await loadAllowlist(env, ownerEmail);
  const ip = clientIp(request);
  return jsonNoStore({ ok: true, cidrs, currentIp: ip, currentAllowed: ipAllowed(ip, cidrs), ...extra });
}

async function getIpAllowlist(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return allowlistResponse(request, env, access.ownerEmail);
}

async function saveIpAllowlist(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, AllowlistBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { cidrs, errors } = normalizeAllowlist(parsed.data.cidrs);
  if (errors.length) return jsonNoStore({ error: errors.join(" "), errors }, 400);
  const ip = clientIp(request);
  if (cidrs.length && !ipAllowed(ip, cidrs) && !parsed.data.confirmLockout) {
    return jsonNoStore(
      {
        error: `Your current network (${ip || "unknown"}) isn't on this list. Saving it would sign you out of this workspace right away, and you could only get back in from a listed network.`,
        code: "IP_LOCKOUT",
        currentIp: ip
      },
      409
    );
  }
  await saveAllowlist(env, access.ownerEmail, cidrs, access.userEmail || access.ownerEmail);
  return allowlistResponse(request, env, access.ownerEmail);
}

export { getIpAllowlist, saveIpAllowlist };
