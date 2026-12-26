import { fetchPublicUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { htmlTitle, lastGoodCaptureUrl, parseLastCapture } from "../../shared/wayback.js";
import { runBounded } from "./bounded.js";

/** @typedef {import("./backlinks.js").LinkTarget} LinkTarget */

export const TARGETS_CHECKED = 30;
const ARCHIVE_LOOKUPS = 10;
const TIMEOUT_MS = 10_000;
const TITLE_BYTES = 200_000;
const USER_AGENT = "SEOFixKitBot/1.0 (+https://seofixkit.com/bot)";

/** @template T, R @param {(item: T) => Promise<R>} worker */
const quietly = (worker) => async (/** @type {T} */ item) => {
  try {
    return await worker(item);
  } catch {
    return null;
  }
};

async function statusOf(
  /** @type {string} */ url,
  /** @type {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} */ fetcher,
  /** @type {(host: string) => Promise<boolean>} */ resolver
) {
  const { response } = await fetchPublicUrl(
    fetcher,
    url,
    {
      method: "GET",
      headers: { "user-agent": USER_AGENT, accept: "text/html,*/*" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    },
    { privateAddressResolver: resolver }
  );
  response.body?.cancel?.().catch?.(() => {});
  return Number(response.status) || 0;
}

async function archivedCopy(
  /** @type {string} */ url,
  /** @type {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} */ fetcher
) {
  const index = await fetcher(lastGoodCaptureUrl(url), {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!index.ok) return null;
  const capture = parseLastCapture(await index.json().catch(() => null));
  if (!capture) return null;
  let archivedTitle = "";
  const page = await fetcher(capture.rawUrl, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }).catch(() => null);
  if (page?.ok) archivedTitle = htmlTitle((await page.text().catch(() => "")).slice(0, TITLE_BYTES));
  return { archivedAt: capture.archivedAt, archiveUrl: capture.archiveUrl, archivedTitle };
}

export async function brokenBacklinkTargets(
  /** @type {LinkTarget[] | undefined} */ targetList,
  { fetcher = safeFetch, resolver = (/** @type {string} */ host) => resolvesToPrivateAddress(host, fetcher) } = {}
) {
  const targets = (Array.isArray(targetList) ? targetList : []).slice(0, TARGETS_CHECKED);
  const statuses = await runBounded(
    targets,
    5,
    quietly((/** @type {LinkTarget} */ target) => statusOf(/** @type {string} */ (target.url), fetcher, resolver))
  );
  const broken = targets
    .map((target, index) => ({ ...target, status: statuses[index] }))
    .filter((target) => target.status === 404 || target.status === 410);
  const archived = await runBounded(
    broken.slice(0, ARCHIVE_LOOKUPS),
    3,
    quietly((/** @type {LinkTarget} */ target) => archivedCopy(/** @type {string} */ (target.url), fetcher))
  );
  return broken.map((target, index) => ({ ...target, ...(archived[index] || {}) }));
}
