const ACCOUNT_LIMIT_PATTERN =
  /\b(daily|for today|per day|account|quota|plan|billing|subscription|not enabled|not entitled|time limit)\b/i;
const BUSY_PATTERN =
  /\b(429|too many requests|rate[- ]?limit(ed)?|concurren(t|cy)|capacity|no browser available|too many browsers|max(imum)? (number of )?(sessions|browsers))\b/i;

/** @typedef {{ message?: unknown, status?: unknown, cause?: unknown }} ErrorLike */

/** @param {unknown} error what the browser launch threw */
function launchErrorText(error) {
  const parts = [];
  let current = /** @type {ErrorLike | null | undefined} */ (error);
  for (let depth = 0; current && depth < 4; depth += 1) {
    parts.push(String(current?.message || current || ""));
    if (current?.status) parts.push(String(current.status));
    current = /** @type {ErrorLike | null | undefined} */ (current?.cause);
  }
  return parts.join(" ");
}

/** @param {unknown} error what the browser launch threw */
function classifyBrowserLaunchError(error) {
  const text = launchErrorText(error);
  if (ACCOUNT_LIMIT_PATTERN.test(text)) return "fatal";
  const thrown = /** @type {(ErrorLike & { cause?: ErrorLike | null }) | null | undefined} */ (error);
  const status = Number(thrown?.status || thrown?.cause?.status || 0);
  return status === 429 || BUSY_PATTERN.test(text) ? "busy" : "fatal";
}

const BROWSER_LAUNCH_MESSAGE = "The check couldn’t run right now. Try again in a minute.";

/** @param {unknown} error what the browser launch threw */
function browserLaunchError(error) {
  if (classifyBrowserLaunchError(error) === "busy") {
    /** @type {Error & { code?: string }} */
    const busyError = new Error("Audit capacity is busy right now. Your audit stays queued and retries automatically.");
    busyError.code = "BROWSER_BUSY";
    busyError.cause = error;
    return busyError;
  }
  const reason = String(/** @type {ErrorLike | null | undefined} */ (error)?.message || error || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  console.error("audit browser could not start", reason);
  /** @type {Error & { code?: string }} */
  const launchError = new Error(BROWSER_LAUNCH_MESSAGE);
  launchError.code = "BROWSER_LAUNCH_FAILED";
  launchError.cause = error;
  return launchError;
}

const DEAD_BROWSER_PATTERN =
  /target closed|session closed|connection closed|browser (has )?disconnected|websocket is not open|browser closed|protocol error.*(closed|detached)/i;

/** @param {{ isConnected?: () => boolean, connected?: boolean } | null | undefined} browser
 * @param {unknown} error what the browser call threw */
function browserLooksDead(browser, error) {
  const connected =
    typeof browser?.isConnected === "function"
      ? browser.isConnected()
      : typeof browser?.connected === "boolean"
        ? browser.connected
        : true;
  return (
    connected === false ||
    DEAD_BROWSER_PATTERN.test(String(/** @type {ErrorLike | null | undefined} */ (error)?.message || ""))
  );
}

const PAGESPEED_REASONS = {
  429: "PageSpeed Insights was too busy to answer (Google's shared quota was used up), so these load times come from our own browser.",
  timeout: "PageSpeed Insights took too long to answer, so these load times come from our own browser.",
  server: "PageSpeed Insights had a problem on Google's side, so these load times come from our own browser.",
  other: "PageSpeed Insights could not test this page, so these load times come from our own browser."
};

/** @param {unknown} status the PageSpeed response status */
function pageSpeedFailureReason(status) {
  const code = Number(status || 0);
  if (code === 429) return PAGESPEED_REASONS[429];
  if (code >= 500) return PAGESPEED_REASONS.server;
  return PAGESPEED_REASONS.other;
}

/** @param {unknown} status */
const isRetryableHttpStatus = (status) => Number(status) === 429 || Number(status) >= 500;

/** @param {number} ms */
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @template {{ status?: unknown } | null | undefined} T
 * @param {() => Promise<T>} attempt
 * @param {{ baseMs?: number, jitterMs?: number, random?: () => number, sleep?: ((ms: number) => Promise<unknown>) | null }} [options] */
async function retryOnceOnTransient(attempt, { baseMs = 1000, jitterMs = 1000, random = Math.random, sleep } = {}) {
  const first = await attempt();
  if (!isRetryableHttpStatus(first?.status)) return first;
  await (sleep || defaultSleep)(baseMs + Math.floor(random() * jitterMs));
  return attempt();
}

export {
  BROWSER_LAUNCH_MESSAGE,
  PAGESPEED_REASONS,
  browserLaunchError,
  browserLooksDead,
  classifyBrowserLaunchError,
  isRetryableHttpStatus,
  pageSpeedFailureReason,
  retryOnceOnTransient
};
