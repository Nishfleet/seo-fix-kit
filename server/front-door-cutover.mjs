/** @file Moves seofixkit.com and www between the Worker's own custom domains and the Pages front door
 * (edge/), in one run with the shortest gap Cloudflare allows.
 *
 * node server/front-door-cutover.mjs pages   attach both names to Pages, drop the Worker domains, add the
 *                                           proxied CNAMEs, then wait up to 10 minutes for Pages to answer;
 *                                           if it doesn't, or any step fails, the Worker domains come back.
 * node server/front-door-cutover.mjs worker  put the Worker domains back and take Pages off them.
 * node server/front-door-cutover.mjs trial   put the spare name edge.seofixkit.com on Pages (CNAME and Pages
 *                                           domain) and check it, so the speed can be measured first.
 * node server/front-door-cutover.mjs trial-off  take the spare name off again.
 *
 * Needs CLOUDFLARE_API_TOKEN (Workers Scripts, Cloudflare Pages and DNS edit) and CLOUDFLARE_ACCOUNT_ID.
 * Only the A, AAAA and CNAME records of the two names are touched; mail records are never read for change.
 * Prints names, record types and states, never the token.
 */
import { pathToFileURL } from "node:url";
import { runFrontDoorChecks } from "./front-door-check.mjs";

export const HOSTS = ["seofixkit.com", "www.seofixkit.com"];
export const TRIAL_HOST = "edge.seofixkit.com";
export const WORKER = "seo-fix-kit";
export const PAGES_PROJECT = "seo-fix-kit-edge";
export const PAGES_TARGET = `${PAGES_PROJECT}.pages.dev`;
const WAIT_MS = 10 * 60 * 1000;
const POLL_MS = 20 * 1000;
const ROUTING_TYPES = new Set(["A", "AAAA", "CNAME"]);
const COMMENT = "Pages front door (server/front-door-cutover.mjs)";

/** @param {{ token: string, account: string, fetcher?: typeof fetch }} options */
export function cloudflare({ token, account, fetcher = fetch }) {
  /** @param {string} method @param {string} path @param {unknown} [body] */
  const call = async (method, path, body) => {
    const response = await fetcher(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) {
      const why = (data.errors || []).map((error) => `${error.code}: ${error.message}`).join("; ");
      throw new Error(`${method} ${path.replace(account, "{account}")} failed (HTTP ${response.status}) ${why}`);
    }
    return data.result;
  };
  return {
    workerDomains: () => call("GET", `/accounts/${account}/workers/domains?service=${WORKER}`),
    addWorkerDomain: (hostname, zoneId) =>
      call("PUT", `/accounts/${account}/workers/domains`, {
        environment: "production",
        hostname,
        service: WORKER,
        zone_id: zoneId
      }),
    dropWorkerDomain: (id) => call("DELETE", `/accounts/${account}/workers/domains/${id}`),
    pagesDomain: (name) => call("GET", `/accounts/${account}/pages/projects/${PAGES_PROJECT}/domains/${name}`),
    pagesDomains: () => call("GET", `/accounts/${account}/pages/projects/${PAGES_PROJECT}/domains`),
    addPagesDomain: (name) => call("POST", `/accounts/${account}/pages/projects/${PAGES_PROJECT}/domains`, { name }),
    retryPagesDomain: (name) => call("PATCH", `/accounts/${account}/pages/projects/${PAGES_PROJECT}/domains/${name}`),
    dropPagesDomain: (name) => call("DELETE", `/accounts/${account}/pages/projects/${PAGES_PROJECT}/domains/${name}`),
    zone: async (name) => (await call("GET", `/zones?name=${name}`))?.[0],
    records: (zoneId, name) => call("GET", `/zones/${zoneId}/dns_records?name=${name}&per_page=100`),
    allRecords: (zoneId) => call("GET", `/zones/${zoneId}/dns_records?per_page=500`),
    addCname: (zoneId, name) =>
      call("POST", `/zones/${zoneId}/dns_records`, {
        type: "CNAME",
        name,
        content: PAGES_TARGET,
        proxied: true,
        ttl: 1,
        comment: COMMENT
      }),
    dropRecord: (zoneId, id) => call("DELETE", `/zones/${zoneId}/dns_records/${id}`)
  };
}

/** @param {string} message */
const log = (message) => console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @description Writes down what routes the two names today, before anything changes. */
export async function snapshot(api, zoneId) {
  const domains = await api.workerDomains();
  log(`Worker custom domains: ${domains.map((d) => d.hostname).join(", ") || "none"}`);
  const records = await api.allRecords(zoneId);
  for (const record of records) {
    const shown = ROUTING_TYPES.has(record.type) ? ` -> ${record.content}${record.proxied ? " (proxied)" : ""}` : "";
    log(`DNS ${record.type} ${record.name}${shown}`);
  }
  return { domains, records };
}

/** @param {(url: string, init?: RequestInit) => Promise<Response>} fetcher */
export async function servedByPages(host, fetcher = fetch) {
  try {
    const response = await fetcher(`https://${host}/api/health?front-door=${Date.now()}`, { redirect: "manual" });
    return response.headers.get("x-front-door") === "pages";
  } catch {
    return false;
  }
}

/** @description Puts the Worker domains back and takes the Pages names and their CNAMEs off. */
export async function toWorker(api, zoneId) {
  const attached = new Set((await api.workerDomains()).map((d) => d.hostname));
  for (const host of HOSTS) {
    const ours = (await api.records(zoneId, host)).filter(
      (record) => record.type === "CNAME" && record.content === PAGES_TARGET
    );
    for (const record of ours) {
      await api.dropRecord(zoneId, record.id);
      log(`Removed CNAME ${host} -> ${PAGES_TARGET}`);
    }
    if (!attached.has(host)) {
      await api.addWorkerDomain(host, zoneId);
      log(`Worker custom domain back on ${host}`);
    }
  }
  const pagesNames = new Set((await api.pagesDomains().catch(() => [])).map((d) => d.name));
  for (const host of HOSTS) {
    if (!pagesNames.has(host)) continue;
    await api.dropPagesDomain(host).catch((error) => log(`Could not take ${host} off Pages: ${error.message}`));
    log(`Took ${host} off the Pages project`);
  }
}

/** @param {ReturnType<typeof cloudflare>} api @param {string} zoneId */
export async function toPages(api, zoneId, { fetcher = fetch, waitMs = WAIT_MS, pollMs = POLL_MS } = {}) {
  const pagesNames = new Set((await api.pagesDomains()).map((d) => d.name));
  for (const host of HOSTS) {
    if (pagesNames.has(host)) continue;
    await api.addPagesDomain(host);
    log(`Added ${host} to the Pages project`);
  }
  const workerDomains = (await api.workerDomains()).filter((d) => HOSTS.includes(d.hostname));
  for (const domain of workerDomains) {
    await api.dropWorkerDomain(domain.id);
    log(`Dropped the Worker custom domain ${domain.hostname}`);
  }
  for (const host of HOSTS) {
    const routing = (await api.records(zoneId, host)).filter((record) => ROUTING_TYPES.has(record.type));
    if (routing.some((record) => record.type === "CNAME" && record.content === PAGES_TARGET)) continue;
    if (routing.length) throw new Error(`${host} still has ${routing.map((r) => r.type).join(", ")} records`);
    await api.addCname(zoneId, host);
    log(`Added proxied CNAME ${host} -> ${PAGES_TARGET}`);
  }
  return waitForPages(api, HOSTS, { fetcher, waitMs, pollMs });
}

/** @description Polls until Pages calls every name active and answers for it, or the wait runs out. */
export async function waitForPages(api, hosts, { fetcher = fetch, waitMs = WAIT_MS, pollMs = POLL_MS } = {}) {
  const deadline = Date.now() + waitMs;
  const live = new Set();
  while (Date.now() < deadline) {
    for (const host of hosts) {
      if (live.has(host)) continue;
      const domain = await api.pagesDomain(host).catch(() => null);
      if (domain?.status !== "active" && domain?.status !== "initializing")
        await api.retryPagesDomain(host).catch(() => {});
      if (domain?.status === "active" && (await servedByPages(host, fetcher))) {
        live.add(host);
        log(`${host} is answered by Pages`);
      } else log(`${host}: Pages says ${domain?.status || "unknown"}`);
    }
    if (live.size === hosts.length) return true;
    await sleep(pollMs);
  }
  return false;
}

/** @description Puts the spare name on the Pages front door, for measuring before the live names move. */
export async function addTrial(api, zoneId, { fetcher = fetch, waitMs = WAIT_MS, pollMs = POLL_MS } = {}) {
  const routing = (await api.records(zoneId, TRIAL_HOST)).filter((record) => ROUTING_TYPES.has(record.type));
  const ours = routing.some((record) => record.type === "CNAME" && record.content === PAGES_TARGET);
  if (!ours && routing.length)
    throw new Error(`${TRIAL_HOST} already has ${routing.map((r) => r.type).join(", ")} records`);
  const pagesNames = new Set((await api.pagesDomains()).map((d) => d.name));
  if (!pagesNames.has(TRIAL_HOST)) {
    await api.addPagesDomain(TRIAL_HOST);
    log(`Added ${TRIAL_HOST} to the Pages project`);
  }
  if (!ours) {
    await api.addCname(zoneId, TRIAL_HOST);
    log(`Added proxied CNAME ${TRIAL_HOST} -> ${PAGES_TARGET}`);
  }
  return waitForPages(api, [TRIAL_HOST], { fetcher, waitMs, pollMs });
}

/** @description Takes the spare name off Pages and removes only the CNAME this script added. */
export async function dropTrial(api, zoneId) {
  for (const record of await api.records(zoneId, TRIAL_HOST)) {
    if (record.type !== "CNAME" || record.content !== PAGES_TARGET) continue;
    await api.dropRecord(zoneId, record.id);
    log(`Removed CNAME ${TRIAL_HOST} -> ${PAGES_TARGET}`);
  }
  const pagesNames = new Set((await api.pagesDomains()).map((d) => d.name));
  if (pagesNames.has(TRIAL_HOST)) {
    await api.dropPagesDomain(TRIAL_HOST);
    log(`Took ${TRIAL_HOST} off the Pages project`);
  }
}

async function main() {
  const direction = process.argv[2];
  if (!["pages", "worker", "trial", "trial-off"].includes(direction))
    throw new Error("Usage: front-door-cutover.mjs pages|worker|trial|trial-off");
  const token = process.env.CLOUDFLARE_API_TOKEN || "";
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || "";
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed");
  const api = cloudflare({ token, account });
  const zone = await api.zone(HOSTS[0]);
  if (!zone?.id) throw new Error(`No zone found for ${HOSTS[0]}`);
  await snapshot(api, zone.id);

  if (direction === "trial") {
    if (!(await addTrial(api, zone.id))) throw new Error(`Pages did not answer for ${TRIAL_HOST} within 10 minutes`);
    if ((await runFrontDoorChecks(`https://${TRIAL_HOST}`, { pages: true })) > 0)
      throw new Error(`${TRIAL_HOST} failed its checks`);
    log(`${TRIAL_HOST} runs through the Pages front door; seofixkit.com and www are unchanged.`);
    return;
  }
  if (direction === "trial-off") {
    await dropTrial(api, zone.id);
    log(`${TRIAL_HOST} is off the Pages front door.`);
    return;
  }

  if (direction === "worker") {
    await toWorker(api, zone.id);
    log("Back on the Worker's own custom domains.");
    return;
  }

  log(`Checking https://${PAGES_TARGET} before touching the live names`);
  if ((await runFrontDoorChecks(`https://${PAGES_TARGET}`, { pages: true })) > 0)
    throw new Error("The Pages front door failed its checks, so nothing was changed");

  let moved;
  try {
    moved = await toPages(api, zone.id);
    if (moved) {
      if ((await runFrontDoorChecks(`https://${HOSTS[0]}`, { pages: true })) > 0)
        throw new Error(`${HOSTS[0]} failed its checks`);
    } else log("Pages did not answer for both names within 10 minutes");
  } catch (error) {
    log(`Cutover step failed: ${error instanceof Error ? error.message : String(error)}`);
    moved = false;
  }
  if (moved) {
    log("seofixkit.com and www now run through the Pages front door.");
    return;
  }
  log("Switching back to the Worker's own custom domains");
  await toWorker(api, zone.id);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    await main();
  } catch (error) {
    console.log(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
