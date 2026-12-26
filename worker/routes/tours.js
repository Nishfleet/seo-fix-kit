import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";

export const TOURS = ["first-report"];

const SeenBody = body({ outcome: z.enum(["done", "skipped"]).optional() });

const userOf = (/** @type {{ userEmail?: string, memberEmail?: string, ownerEmail?: string }} */ access) =>
  String(access.userEmail || access.memberEmail || access.ownerEmail).toLowerCase();

/** @param {Request} request
 * @param {Env} env */
export async function listTours(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const rows = await env.WAITLIST_DB.prepare(`SELECT tour FROM user_tours WHERE user_email = ?`)
    .bind(userOf(access))
    .all();
  return jsonNoStore({ ok: true, seen: (rows.results || []).map((row) => row.tour) });
}

/** @param {Request} request
 * @param {Env} env */
export async function markTourSeen(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const tour = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  if (!TOURS.includes(tour)) return jsonNoStore({ error: "Unknown tour." }, 404);
  const parsed = await parseJsonBody(request, SeenBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO user_tours (user_email, tour, outcome, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_email, tour) DO
      NOTHING`
  )
    .bind(userOf(access), tour, parsed.data.outcome || "done", new Date().toISOString())
    .run();
  return jsonNoStore({ ok: true, tour });
}
