import { jsonNoStore } from "../../lib/http.js";
import { checkQuotaSet, requestNetworkHash } from "../../lib/security.js";
import { hourWindow } from "../../lib/text.js";
import { recordAccessEvent, isBeaconStep } from "../../lib/access-events.js";
import { parseJsonBody } from "../../lib/validation.js";
import { AccessBeaconBody, funnelKeyFromRequest, landingPathFromRequest } from "./bodies.js";

/** @param {Request} request @param {Env} env */
export async function recordAccessBeacon(request, env) {
  const parsed = await parseJsonBody(request, AccessBeaconBody);
  if (parsed.error) return new Response(null, { status: 204 });
  const body = parsed.data;
  const step = body.step;
  if (!isBeaconStep(step)) return jsonNoStore({ error: "Unknown step." }, 400);
  const quota = await accessBeaconQuotaStatus(request, env);
  if (!quota.ok) return new Response(null, { status: 204 });
  const ownerEmail = body.email;
  await recordAccessEvent(env, {
    step,
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail,
    source: body.source || "spa-beacon",
    landingPath: landingPathFromRequest(body, "/"),
    request,
    metadata: { beacon: true, timeOnPageMs: body.timeOnPageMs === undefined ? null : Math.round(body.timeOnPageMs) }
  });
  return new Response(null, { status: 204 });
}

/** @param {Request} request @param {Env} env */
export async function accessBeaconQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  return checkQuotaSet(env, [
    {
      bucket: `beacon:ip:${hour.key}:${ipHash}`,
      limit: 240,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many activation beacons from this network."
    }
  ]);
}
