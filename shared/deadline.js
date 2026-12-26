/** @param {number} timeoutMs */
export function deadline(timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    cancel: () => controller.abort(),
    stopped: () => (controller.signal.aborted ? (timedOut ? "timeout" : "cancelled") : ""),
    clear: () => clearTimeout(timer)
  };
}

/** @template T @param {(signal: AbortSignal) => T | Promise<T>} work @param {number} timeoutMs */
export async function runWithin(work, timeoutMs) {
  const limit = deadline(timeoutMs);
  const ended = new Promise((resolve) => limit.signal.addEventListener("abort", resolve, { once: true }));
  const running = Promise.resolve().then(() => work(limit.signal));
  running.catch(() => {});
  try {
    const value = /** @type {T} @description when the deadline wins the race, the check below drops the value */ (
      await Promise.race([running, ended])
    );
    return limit.stopped() ? { stopped: limit.stopped() } : { value };
  } catch (error) {
    if (limit.stopped()) return { stopped: limit.stopped() };
    throw error;
  } finally {
    limit.clear();
  }
}
