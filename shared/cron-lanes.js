/** @description Cron trigger to lane: one Cloudflare trigger per lane, each every 15 minutes, a minute apart. cloudflare.config.ts lists the same schedules. */
export const CRON_LANES = Object.freeze({
  "*/15 * * * *": "audits",
  "1,16,31,46 * * * *": "monitoring",
  "2,17,32,47 * * * *": "crawls",
  "3,18,33,48 * * * *": "messaging",
  "4,19,34,49 * * * *": "data"
});

export const LANE_NAMES = Object.freeze([...new Set(Object.values(CRON_LANES))]);

const MINUTE_MS = 60_000;

/** @description How often each lane's trigger fires. */
export const LANE_INTERVAL_MS = 15 * MINUTE_MS;

/** @description A lane stops starting new jobs after this long, and jobs not yet started wait for the next tick. */
export const LANE_BUDGET_MS = 12 * MINUTE_MS;

/** @description Slack on top of the expected interval before a lane counts as stale: two missed ticks, so one late or skipped trigger never pages anyone. */
export const LANE_GRACE_MS = 30 * MINUTE_MS;

/** @description Oldest acceptable lane start: the trigger should fire every interval. */
export const LANE_MAX_START_AGE_MS = LANE_INTERVAL_MS + LANE_GRACE_MS;

/** @description Oldest acceptable lane finish: a run may take its whole budget, so the limit adds it. */
export const LANE_MAX_FINISH_AGE_MS = LANE_INTERVAL_MS + LANE_BUDGET_MS + LANE_GRACE_MS;

/** @param {string | null | undefined} stamp @param {number} now @returns {number | null} */
const minutesSince = (stamp, now) => {
  const at = Date.parse(stamp || "");
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / MINUTE_MS)) : null;
};

/** @description Age of each lane's last start and last finish, read from the `lane:<name>` rows of ops_heartbeats.
 * A lane with no row has null ages.
 * @param {Array<{ name: string, updated_at?: string, last_ok_at?: string }>} rows
 * @param {number} now
 * @returns {Array<{ lane: string, startedMinutesAgo: number | null, finishedMinutesAgo: number | null }>}
 */
export function laneAges(rows = [], now = Date.now()) {
  const byName = new Map(rows.map((row) => [row.name, row]));
  return LANE_NAMES.map((lane) => {
    const row = byName.get(`lane:${lane}`);
    return {
      lane,
      startedMinutesAgo: row ? minutesSince(row.updated_at, now) : null,
      finishedMinutesAgo: row ? minutesSince(row.last_ok_at, now) : null
    };
  });
}

/** @description Why a lane is stale, or "" when it is fresh. A lane with no start or no finish on record is stale, so a check built on this fails closed.
 * @param {{ lane: string, startedMinutesAgo: number | null, finishedMinutesAgo: number | null }} age
 * @returns {string}
 */
export function laneStaleReason(age) {
  const startLimit = LANE_MAX_START_AGE_MS / MINUTE_MS;
  const finishLimit = LANE_MAX_FINISH_AGE_MS / MINUTE_MS;
  if (age.startedMinutesAgo === null) return `cron lane ${age.lane} has never started`;
  if (age.startedMinutesAgo > startLimit) {
    return `cron lane ${age.lane} last started ${age.startedMinutesAgo} min ago (limit ${startLimit})`;
  }
  if (age.finishedMinutesAgo === null) return `cron lane ${age.lane} has never finished a run`;
  if (age.finishedMinutesAgo > finishLimit) {
    return `cron lane ${age.lane} last finished a run ${age.finishedMinutesAgo} min ago (limit ${finishLimit})`;
  }
  return "";
}
