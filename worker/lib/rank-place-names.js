import { placeCodeOfMarket } from "../../shared/rank-places.js";

export async function rankPlaceNames(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {{ market: string }[]} */ rows
) {
  const codes = [...new Set(rows.map((row) => placeCodeOfMarket(row.market)).filter(Boolean))].slice(0, 90);
  if (!codes.length || !env?.WAITLIST_DB) return new Map();
  const found = await env.WAITLIST_DB.prepare(
    `SELECT place_code, place_name FROM rank_device_sites WHERE owner_email = ? AND place_code IN (${codes.map(() => "?").join(", ")})`
  )
    .bind(ownerEmail, ...codes)
    .all()
    .catch(() => ({ results: [] }));
  return new Map(
    (found.results || []).filter((row) => row.place_name).map((row) => [Number(row.place_code), row.place_name])
  );
}
