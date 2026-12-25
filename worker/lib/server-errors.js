/** @param {Env | null | undefined} env @param {string} path @param {any} error @param {string} [method] */
async function logServerError(env, path, error, method = "TASK") {
  const message = String(error?.message || error || "").slice(0, 300);
  console.error(`Background step failed: ${path}`, error);
  try {
    await env?.WAITLIST_DB?.prepare(`INSERT INTO server_errors (created_at, method, path, message) VALUES (?, ?, ?, ?)`)
      .bind(new Date().toISOString(), String(method).slice(0, 20), String(path).slice(0, 300), message)
      .run();
  } catch {
    return;
  }
}

/** @param {Env | null | undefined} env @param {string} label @param {Array<[string, () => unknown]>} steps
 * @returns {Promise<string[]>} the names of the steps that threw */
async function runIsolatedSteps(env, label, steps) {
  /** @type {string[]} */
  const failed = [];
  for (const [name, step] of steps) {
    try {
      await step();
    } catch (error) {
      failed.push(name);
      await logServerError(env, `${label}:${name}`, error);
    }
  }
  return failed;
}

export { logServerError, runIsolatedSteps };
