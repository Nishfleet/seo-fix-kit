/**
 * @description One database, and one set of recorded emails, pull requests and fake sites, for each Playwright test.
 * Every request a test makes carries E2E_DB_HEADER (e2e/fixtures.mjs sets it on the page, every new browser context
 * and the request fixture), and e2e/server.mjs serves it from that test's own state, so no test can read or change
 * another's rows, whatever its queries select. The header is `<worker>/<test>`: a Playwright worker runs one test at
 * a time, so when a worker's next test starts, its last test's state is dropped and that name is refused from then on.
 * A browser's service worker fetches its script and the app's built files without the test's headers; with `required`
 * those reads get the state named "", which createTestDatabases' caller makes read-only, so no test can leave rows
 * there for another to find.
 */

export const E2E_DB_HEADER = "x-e2e-db";

/** A test's state that nothing used for this long is dropped: no test runs this long, and the last test of each
 * worker is never followed by another that would drop it. */
export const IDLE_MS = 10 * 60_000;

/**
 * @template T
 * @param {{ create: (name: string) => T, required: boolean, now?: () => number }} options `create` builds one test's
 *   state, and the state named "" for requests without the header; with `required`, such a request may only read
 */
export function createTestDatabases({ create, required, now = Date.now }) {
  /** @type {Map<string, { state: T, usedAt: number }>} */
  const live = new Map();
  /** @type {Map<string, string>} the test each worker runs now */
  const current = new Map();
  /** @type {Set<string>} */
  const retired = new Set();

  function sweep() {
    const cutoff = now() - IDLE_MS;
    for (const [name, entry] of live) {
      if (entry.usedAt >= cutoff) continue;
      live.delete(name);
      if (name) retired.add(name);
    }
  }

  /**
   * @param {string | null | undefined} header the request's E2E_DB_HEADER value
   * @param {string} method the request's method
   * @returns {{ ok: true, name: string, state: T } | { ok: false, status: number, error: string }}
   */
  function resolve(header, method) {
    const name = String(header || "").trim();
    if (!name && required && !["GET", "HEAD"].includes(method))
      return {
        ok: false,
        status: 400,
        error: `a ${method} needs the ${E2E_DB_HEADER} header: import test from e2e/fixtures.mjs, which sends it`
      };
    if (name && !/^[^/\s]+\/\S+$/.test(name))
      return { ok: false, status: 400, error: `${E2E_DB_HEADER} is "<worker>/<test>", not "${name}"` };
    if (retired.has(name))
      return { ok: false, status: 410, error: `the test that used ${E2E_DB_HEADER} "${name}" has finished` };
    sweep();
    if (name) {
      const worker = name.slice(0, name.indexOf("/"));
      const previous = current.get(worker);
      if (previous !== undefined && previous !== name) {
        live.delete(previous);
        retired.add(previous);
      }
      current.set(worker, name);
    }
    let entry = live.get(name);
    if (!entry) {
      entry = { state: create(name), usedAt: now() };
      live.set(name, entry);
    }
    entry.usedAt = now();
    return { ok: true, name, state: entry.state };
  }

  return { resolve, size: () => live.size };
}
