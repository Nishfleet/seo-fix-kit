import { DurableObject } from "cloudflare:workers";

/** @description Failures in a row before a down alert: one blip is not an outage. */
const FAILS_TO_ALERT = 2;
/** @description While the site stays down, the alert repeats this often. */
const REMIND_MS = 6 * 60 * 60_000;
const FETCH_TIMEOUT_MS = 10_000;
/** @description The main Worker's in-process probes run every 15 minutes; older than this means its cron stopped. */
const PROBES_STALE_MINUTES = 45;

/** @description Fetches one address with a timeout. @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher @param {string} url */
async function fetchJson(fetcher, url) {
  const started = Date.now();
  try {
    const response = await fetcher(url, {
      headers: { "user-agent": "seo-fix-kit-watchdog", "cache-control": "no-cache" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body, ms: Date.now() - started, error: "" };
  } catch (error) {
    return { status: 0, body: null, ms: Date.now() - started, error: String(error?.message || error) };
  }
}

/** @description Checks the public health address and the freshness of the main Worker's own probes.
 * A 404 from the probes address means that address isn't deployed yet, which is not an outage, and "never ran"
 * counts only once the watchdog has seen them run, so a fresh deploy of both Workers doesn't page anyone.
 * @param {string} site @param {(input: string, init?: RequestInit) => Promise<Response>} [fetcher]
 * @param {boolean} [seenProbes]
 * @returns {Promise<{ ok: boolean, problems: string[], sawProbes: boolean }>} */
export async function probeSite(site, fetcher = fetch, seenProbes = false) {
  const problems = [];
  const health = await fetchJson(fetcher, `${site}/api/health`);
  if (health.error) problems.push(`/api/health did not answer: ${health.error}`);
  else if (health.status !== 200) problems.push(`/api/health answered ${health.status}`);
  else if (health.body?.ok === false) problems.push("/api/health says ok: false");
  const probes = await fetchJson(fetcher, `${site}/api/health/synthetic`);
  const age = probes.body?.lastRunMinutesAgo;
  if (probes.error) problems.push(`/api/health/synthetic did not answer: ${probes.error}`);
  else if (probes.status === 404) {
    /** @description Not deployed yet: nothing to judge. */
  } else if (probes.status !== 200 || probes.body?.ok !== true)
    problems.push(`/api/health/synthetic answered ${probes.status}: the main Worker can't read its own checks`);
  else if (typeof age === "number" && age > PROBES_STALE_MINUTES)
    problems.push(`the main Worker's own checks last ran ${age} minutes ago`);
  else if (age == null && seenProbes) problems.push("the main Worker's own checks haven't run for 2 days");
  return { ok: problems.length === 0, problems, sawProbes: typeof age === "number" };
}

/** @typedef {{ fails: number, down: boolean, since: number, lastAlertAt: number, announced: string, seenProbes?: boolean }} WatchState */

/** @description What to send after one check, and the state to keep. Pure, so it is tested without a clock.
 * @param {WatchState} state @param {{ ok: boolean, problems: string[] }} result @param {number} now @param {string} site
 * @returns {{ state: WatchState, alert: null | { kind: "down" | "still-down" | "up", text: string } }} */
export function nextStep(state, result, now, site) {
  if (result.ok) {
    if (!state.down) return { state: { ...state, fails: 0 }, alert: null };
    const minutes = Math.round((now - state.since) / 60_000);
    return {
      state: { ...state, fails: 0, down: false, since: 0, lastAlertAt: now },
      alert: { kind: "up", text: `${site} is back after about ${minutes} minutes.` }
    };
  }
  const fails = state.fails + 1;
  const why = result.problems.join("; ");
  if (!state.down) {
    if (fails < FAILS_TO_ALERT) return { state: { ...state, fails }, alert: null };
    return {
      state: { ...state, fails, down: true, since: now, lastAlertAt: now },
      alert: { kind: "down", text: `${site} is down (${fails} checks in a row): ${why}` }
    };
  }
  if (now - state.lastAlertAt < REMIND_MS) return { state: { ...state, fails }, alert: null };
  const minutes = Math.round((now - state.since) / 60_000);
  return {
    state: { ...state, fails, lastAlertAt: now },
    alert: { kind: "still-down", text: `${site} is still down after ${minutes} minutes: ${why}` }
  };
}

/** @description Which ways an alert can go, without any value: changes when a target is added, so the
 * watchdog announces itself again through the new one. @param {Record<string, any>} env */
export function targetSignature(env) {
  return [env.WATCHDOG_NTFY_URL ? "ntfy" : "", env.EMAIL && env.WATCHDOG_EMAIL_TO ? "email" : ""].join("+");
}

/** @description Sends one alert every way that is set up. Never throws.
 * @param {Record<string, any>} env @param {{ kind: string, text: string }} alert @param {typeof fetch} [fetcher]
 * @returns {Promise<{ delivered: boolean, pushed: boolean, emailed: boolean, errors: string[] }>} */
export async function sendAlert(env, alert, fetcher = fetch) {
  const errors = [];
  let pushed = false;
  let emailed = false;
  const title = alert.kind === "up" ? "Site is back" : alert.kind === "on" ? "Watchdog is on" : "Site is down";
  if (env.WATCHDOG_NTFY_URL) {
    try {
      const response = await fetcher(String(env.WATCHDOG_NTFY_URL), {
        method: "POST",
        headers: { title: `SEO Fix Kit: ${title}`, priority: alert.kind === "down" ? "urgent" : "default" },
        body: alert.text,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      pushed = response.ok;
      if (!response.ok) errors.push(`ntfy answered ${response.status}`);
    } catch (error) {
      errors.push(`ntfy failed: ${String(error?.message || error)}`);
    }
  } else errors.push("no push target is set (WATCHDOG_NTFY_URL)");
  if (env.EMAIL && env.WATCHDOG_EMAIL_TO) {
    try {
      await env.EMAIL.send({
        from: String(env.WATCHDOG_EMAIL_FROM || env.WATCHDOG_EMAIL_TO),
        to: String(env.WATCHDOG_EMAIL_TO),
        subject: `SEO Fix Kit watchdog: ${title}`,
        text: `${alert.text}\n\nSent by the seo-fix-kit-watchdog Worker, which checks the site every 5 minutes.`
      });
      emailed = true;
    } catch (error) {
      errors.push(`email failed: ${String(error?.message || error)}`);
    }
  } else errors.push("no email target is set");
  return { delivered: pushed || emailed, pushed, emailed, errors };
}

/** @description Writes the alert where the admin page lists alerts. Best effort: an outage of D1 must not stop alerts.
 * @param {Record<string, any>} env @param {string} kind @param {string} text
 * @param {{ delivered: boolean, pushed: boolean, emailed: boolean, errors: string[] }} result @param {number} now */
export async function recordAlert(env, kind, text, result, now) {
  if (!env.WAITLIST_DB) return;
  const at = new Date(now).toISOString();
  const error = result.delivered
    ? ""
    : `Watchdog has no alert target that worked: ${result.errors.join("; ")}`.slice(0, 500);
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO ops_digest_runs (digest_key, status, summary_json, sent_at, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        `alert:watchdog-${kind}:${at}`,
        result.delivered ? "sent" : "error",
        JSON.stringify({ text, pushed: result.pushed, emailed: result.emailed }),
        result.delivered ? at : null,
        error,
        at,
        at
      )
      .run();
  } catch (dbError) {
    console.error("Watchdog could not record its alert", String(dbError?.message || dbError));
  }
}

/** @description Holds the watchdog's memory between runs (failures in a row, down since, last alert), so it
 * alerts once per outage and once when the site is back, with no dependence on the main Worker's database. */
export class WatchdogState extends DurableObject {
  /** @param {{ now?: number, fetcher?: typeof fetch }} [options] */
  async run({ now = Date.now(), fetcher = fetch } = {}) {
    const env = /** @type {Record<string, any>} */ (this.env);
    const site = String(env.WATCHDOG_SITE || "https://seofixkit.com").replace(/\/+$/, "");
    /** @type {WatchState} */
    const state = {
      fails: 0,
      down: false,
      since: 0,
      lastAlertAt: 0,
      announced: "",
      ...((await this.ctx.storage.get("state")) || {})
    };
    const signature = targetSignature(env);
    if (state.announced !== signature) {
      const text = `The watchdog is on and checks ${site} every 5 minutes. This message proves its alerts reach you.`;
      const result = await sendAlert(env, { kind: "on", text }, fetcher);
      await recordAlert(env, "on", text, result, now);
      if (!result.delivered) console.error("Watchdog has no alert target that worked", result.errors.join("; "));
      state.announced = signature;
    }
    const result = await probeSite(site, fetcher, Boolean(state.seenProbes));
    const step = nextStep(state, result, now, site);
    step.state.seenProbes = Boolean(state.seenProbes || result.sawProbes);
    if (step.alert) {
      const delivery = await sendAlert(env, step.alert, fetcher);
      await recordAlert(env, step.alert.kind, step.alert.text, delivery, now);
      /** @description Nothing carried it: forget it was sent, so the next run tries again. */
      if (!delivery.delivered && step.alert.kind === "down") step.state = { ...step.state, down: false, since: 0 };
      else if (!delivery.delivered) step.state.lastAlertAt = state.lastAlertAt;
    }
    await this.ctx.storage.put("state", step.state);
    return { result, alert: step.alert, state: step.state };
  }
}

export default {
  /** @param {ScheduledController} _event @param {Record<string, any>} env @param {ExecutionContext} ctx */
  async scheduled(_event, env, ctx) {
    const stub = env.STATE.get(env.STATE.idFromName("seofixkit.com"));
    ctx.waitUntil(stub.run());
  },
  async fetch() {
    return new Response("Not found", { status: 404 });
  }
};
