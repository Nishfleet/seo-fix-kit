import { isSlackWebhookUrl } from "./slack.js";
import { fetchPublicOnce, safeFetch } from "../../shared/url-safety.js";

const TIMEOUT_MS = 8000;

/** @param {unknown} value @returns {string} */
function httpsUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** @param {Partial<Env>} [env] @returns {Array<{ kind: "ntfy" | "slack", url: string }>} */
export function pushAlertTargets(env = {}) {
  /** @type {Array<{ kind: "ntfy" | "slack", url: string }>} */
  const targets = [];
  const ntfy = httpsUrl(env.ALERT_NTFY_URL);
  if (ntfy) targets.push({ kind: "ntfy", url: ntfy });
  const slack = httpsUrl(env.SLACK_ALERT_WEBHOOK_URL);
  if (slack && isSlackWebhookUrl(slack)) targets.push({ kind: "slack", url: slack });
  return targets;
}

/** @param {{ kind: string }} target
 * @param {unknown} line
 * @param {string} [appOrigin]
 * @returns {{ method: string, headers: Record<string, string>, body: string }}
 */
export function pushAlertRequest(target, line, appOrigin = "https://seofixkit.com") {
  const text = String(line || "").slice(0, 1000);
  if (target.kind === "ntfy") {
    return {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        title: "SEO Fix Kit alert",
        priority: "high",
        tags: "warning",
        click: `${appOrigin}/beta/admin`
      },
      body: text
    };
  }
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text: `:rotating_light: SEO Fix Kit alert: ${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}\n<${appOrigin}/beta/admin|Open admin>`
    })
  };
}

/** @param {Partial<Env>} env
 * @param {unknown} line
 * @param {{ fetcher?: (input: string, init?: RequestInit) => Promise<Response> }} [options]
 * @returns {Promise<number>}
 */
export async function sendPushAlert(env, line, { fetcher = safeFetch } = {}) {
  let sent = 0;
  for (const target of pushAlertTargets(env)) {
    try {
      const response = await fetchPublicOnce(
        target.url,
        { ...pushAlertRequest(target, line), signal: AbortSignal.timeout(TIMEOUT_MS) },
        { fetcher }
      );
      if (response.ok) sent += 1;
    } catch {
      continue;
    }
  }
  return sent;
}
