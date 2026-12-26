/** @description The Worker audit engine: the browser, fetch, PageSpeed and axe settings it runs with, and auditing one URL. */
import axeSource from "axe-core/axe.min.js?raw";
import { createAuditEngine } from "../../../shared/audit-engine.js";
import { resolvesToPrivateAddress } from "../../../shared/url-safety.js";
import { timedBrowser } from "../../lib/spend-budget.js";
import { selfAwareFetch } from "../../lib/self-fetch.js";

/** @param {Env} env @param {AbortSignal} [signal] */
export function workerAuditEngine(env, signal) {
  return createAuditEngine({
    launchBrowser: async () => {
      signal?.throwIfAborted();
      const browser = timedBrowser(env, await (await import("@cloudflare/puppeteer")).default.launch(env.BROWSER));
      const close = () => browser.close().catch(() => {});
      if (signal?.aborted) await close();
      else signal?.addEventListener("abort", close, { once: true });
      return browser;
    },
    fetchImpl: selfAwareFetch(env),
    pagespeedApiKey: env.GOOGLE_PAGESPEED_API_KEY || env.PAGESPEED_API_KEY || "",
    pagespeedDisabled: env.SEOFIXKIT_PAGESPEED_DISABLED === "1",
    youtubeApiKey: env.YOUTUBE_API_KEY || "",
    privateAddressResolver: (hostname) => resolvesToPrivateAddress(hostname),
    axeSource: env.SEOFIXKIT_AXE_DISABLED === "1" ? "" : axeSource
  });
}

export async function auditUrl(
  /** @type {string} */ inputUrl,
  /** @type {Env} */ env,
  /** @type {{ signal?: AbortSignal, [option: string]: unknown }} */ options = {}
) {
  const { signal, ...rest } = options;
  return workerAuditEngine(env, signal).auditUrl(inputUrl, rest);
}
