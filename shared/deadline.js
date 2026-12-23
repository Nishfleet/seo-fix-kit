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

export async function runWithin(work, timeoutMs) {
  const limit = deadline(timeoutMs);
  const ended = new Promise((resolve) => limit.signal.addEventListener("abort", resolve, { once: true }));
  const running = Promise.resolve().then(() => work(limit.signal));
  running.catch(() => {});
  try {
    const value = await Promise.race([running, ended]);
    return limit.stopped() ? { stopped: limit.stopped() } : { value };
  } catch (error) {
    if (limit.stopped()) return { stopped: limit.stopped() };
    throw error;
  } finally {
    limit.clear();
  }
}
